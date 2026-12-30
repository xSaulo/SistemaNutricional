import { HttpStatus, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  dateInZone,
  ERROR_CODES,
  nextReminderFire,
  organizationAccess,
  ReminderCreate,
  ReminderItemType,
  ReminderList,
  ReminderRule,
  reminderDateOf,
  ReminderUpdate,
} from '@sn/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { DatabaseService } from '../../database/database.service';
import { ExportRow, forExport } from '../../database/export-rows';
import { reminderRules } from '../../database/schema';
import { ChecklistService } from '../checklist/checklist.service';
import { ClientsService } from '../clients/clients.service';
import { MealPlansService } from '../nutrition/meal-plans.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OrganizationsService } from '../platform/organizations.service';
import { RecordsService } from '../records/records.service';
import { RoutinesService } from '../training/routines.service';
import { WorkoutsService } from '../training/workouts.service';
import { safeErrorSummary } from '../../common/http/db-errors';

type RuleRow = typeof reminderRules.$inferSelect;

/** Recordatorios hechos a mano por cliente. */
export const MAX_MANUAL_REMINDERS = 30;
/** Un aviso atrasado más que esto (trabajador detenido) ya no se manda: se pasa al siguiente. */
const STALE_MS = 2 * 3600_000;
const BATCH = 200;
/** Organizaciones cuyos clientes reciben recordatorios. */

const conflict = (message: string) => new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, message);
const invalid = (fields: Record<string, string>) => new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Revisá los datos marcados.', fields);
const hhmm = (t: string) => t.slice(0, 5);

const ruleDto = (r: RuleRow): ReminderRule => ({
  id: r.id,
  itemType: r.itemType,
  refId: r.refId,
  title: r.title,
  timeOfDay: hhmm(r.timeOfDay),
  daysOfWeek: r.daysOfWeek,
  graceMinutes: r.graceMinutes,
  source: r.source,
  isActive: r.isActive,
  nextFireAt: r.isActive && r.nextFireAt ? r.nextFireAt.toISOString() : null,
});

/** Lo que sale del plan o la rutina vigente y merece recordatorio. */
interface PlannedItem {
  itemType: Extract<ReminderItemType, 'meal' | 'supplement' | 'workout'>;
  refId: string;
  title: string;
  timeOfDay: string;
  daysOfWeek: number;
}

/** Texto y destino de cada recordatorio. */
function messageFor(r: RuleRow): { body: string | null; url: string | null } {
  const late = r.graceMinutes > 0;
  switch (r.itemType) {
    case 'meal':
      return { body: late ? `Todavía no marcaste «${r.title}» de hoy en tu checklist.` : `Es hora de «${r.title}». Marcalo en tu checklist cuando terminés.`, url: '/portal/dieta' };
    case 'supplement':
      return { body: late ? `Todavía no marcaste tu suplemento «${r.title}» de hoy.` : `Es hora de tu suplemento «${r.title}».`, url: '/portal/dieta' };
    case 'workout':
      return { body: late ? `Todavía no registraste «${r.title}» de hoy.` : `Hoy toca «${r.title}». Registralo cuando terminés.`, url: '/portal/entrenamiento' };
    case 'water':
      return { body: 'Acordate de tomar agua y anotarla en tu checklist.', url: '/portal/dieta' };
    case 'questionnaire':
      return { body: 'Tenés el cuestionario semanal por contestar.', url: '/portal/cuestionario' };
    default:
      return { body: null, url: '/portal' };
  }
}

/**
 * Recordatorios de cada cliente (D78, D79). Los de comidas, suplementos y
 * sesiones salen del plan y la rutina vigentes: se regeneran al publicar
 * (conservando los que el cliente apagó) y el cliente o el equipo los ajusta.
 * Los de agua y los demás se crean a mano. El trabajador los manda a su hora,
 * y no avisa si la casilla ya está marcada.
 */
@Injectable()
export class RemindersService implements OnModuleInit {
  private readonly logger = new Logger('Recordatorios');

  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly organizations: OrganizationsService,
    private readonly plans: MealPlansService,
    private readonly routines: RoutinesService,
    private readonly workouts: WorkoutsService,
    private readonly checklist: ChecklistService,
    private readonly notifications: NotificationsService,
    private readonly records: RecordsService,
  ) {}

  onModuleInit(): void {
    this.plans.onActivePlanChanged(async (orgId, clientId, published) => {
      await this.syncFromPlans(orgId, clientId);
      if (published) await this.announce(orgId, clientId, 'Tenés un plan alimenticio nuevo', 'Ya podés verlo en tu portal.', '/portal/dieta');
    });
    // Los suplementos y medicamentos del checklist viven en el expediente (D156).
    this.records.onMedicationsChanged((orgId, clientId) => this.syncFromPlans(orgId, clientId));
    this.routines.onActiveRoutineChanged(async (orgId, clientId, published) => {
      await this.syncFromPlans(orgId, clientId);
      if (published) await this.announce(orgId, clientId, 'Tenés una rutina nueva', 'Ya podés verla en tu portal.', '/portal/entrenamiento');
    });
  }

  private async timeZone(orgId: string): Promise<string> {
    const org = await this.organizations.getAccessInfo(orgId);
    return org?.timezone ?? 'America/Costa_Rica';
  }

  private async announce(orgId: string, clientId: string, title: string, body: string, url: string): Promise<void> {
    const target = (await this.clients.portalTargets(orgId, [clientId])).get(clientId);
    if (!target?.userId) return;
    await this.notifications.notify({ orgId, userId: target.userId, clientId, category: 'plans', title, body, url });
  }

  // ---------------------------------------------------------------------------
  // Consulta y cambios
  // ---------------------------------------------------------------------------

  private portalClientId(actor: Actor): string {
    if (actor.kind !== 'client' || !actor.clientId) throw ApiError.forbidden();
    return actor.clientId;
  }

  private async rows(orgId: string, clientId: string): Promise<RuleRow[]> {
    return this.db
      .tx()
      .select()
      .from(reminderRules)
      .where(and(eq(reminderRules.organizationId, orgId), eq(reminderRules.clientId, clientId)))
      .orderBy(asc(reminderRules.timeOfDay), asc(reminderRules.title));
  }

  private async list(orgId: string, clientId: string): Promise<ReminderList> {
    const target = (await this.clients.portalTargets(orgId, [clientId])).get(clientId);
    return { hasPortalAccess: !!target?.userId, rules: (await this.rows(orgId, clientId)).map(ruleDto) };
  }

  /** Exportación (módulo privacy): los recordatorios del cliente. */
  async exportData(orgId: string, clientId: string): Promise<ExportRow[]> {
    const rows = await this.db
      .tx()
      .select()
      .from(reminderRules)
      .where(and(eq(reminderRules.organizationId, orgId), eq(reminderRules.clientId, clientId)))
      .orderBy(asc(reminderRules.createdAt));
    return forExport(rows);
  }

  async listForClient(actor: Actor): Promise<ReminderList> {
    return this.list(actor.orgId, this.portalClientId(actor));
  }

  async listForMember(actor: Actor, clientId: string): Promise<ReminderList> {
    await this.clients.assertAccess(actor, clientId);
    return this.list(actor.orgId, clientId);
  }

  private async writableClient(actor: Actor, clientId: string | null): Promise<string> {
    if (clientId === null) return this.portalClientId(actor);
    await this.clients.assertAccess(actor, clientId, { writable: true });
    return clientId;
  }

  async create(actor: Actor, clientId: string | null, input: ReminderCreate): Promise<ReminderList> {
    const id = await this.writableClient(actor, clientId);
    const [count] = await this.db
      .tx()
      .select({ n: sql<number>`count(*)::int` })
      .from(reminderRules)
      .where(and(eq(reminderRules.organizationId, actor.orgId), eq(reminderRules.clientId, id), eq(reminderRules.source, 'manual')));
    if ((count?.n ?? 0) >= MAX_MANUAL_REMINDERS) throw conflict(`Se pueden tener hasta ${MAX_MANUAL_REMINDERS} recordatorios propios.`);
    const tz = await this.timeZone(actor.orgId);
    const next = input.isActive ? nextReminderFire(input, tz) : null;
    await this.db
      .tx()
      .insert(reminderRules)
      .values({
        organizationId: actor.orgId,
        clientId: id,
        itemType: input.itemType,
        title: input.title,
        timeOfDay: input.timeOfDay,
        daysOfWeek: input.daysOfWeek,
        graceMinutes: input.graceMinutes,
        source: 'manual',
        isActive: input.isActive,
        nextFireAt: next?.fireAt ?? null,
      });
    return this.list(actor.orgId, id);
  }

  private async rule(orgId: string, clientId: string, ruleId: string): Promise<RuleRow> {
    const [row] = await this.db
      .tx()
      .select()
      .from(reminderRules)
      .where(and(eq(reminderRules.organizationId, orgId), eq(reminderRules.clientId, clientId), eq(reminderRules.id, ruleId)))
      .limit(1);
    if (!row) throw ApiError.notFound('No encontramos ese recordatorio.');
    return row;
  }

  async update(actor: Actor, clientId: string | null, ruleId: string, input: ReminderUpdate): Promise<ReminderList> {
    const id = await this.writableClient(actor, clientId);
    const row = await this.rule(actor.orgId, id, ruleId);
    if (input.title !== undefined && row.source === 'plan' && input.title !== row.title)
      throw invalid({ title: 'El nombre sale del plan; cambialo en el plan.' });
    const merged = {
      timeOfDay: input.timeOfDay ?? row.timeOfDay,
      daysOfWeek: input.daysOfWeek ?? row.daysOfWeek,
      graceMinutes: input.graceMinutes ?? row.graceMinutes,
      isActive: input.isActive ?? row.isActive,
    };
    const next = merged.isActive ? nextReminderFire(merged, await this.timeZone(actor.orgId)) : null;
    await this.db
      .tx()
      .update(reminderRules)
      .set({ ...merged, title: input.title ?? row.title, nextFireAt: next?.fireAt ?? null })
      .where(and(eq(reminderRules.organizationId, actor.orgId), eq(reminderRules.id, row.id)));
    return this.list(actor.orgId, id);
  }

  async remove(actor: Actor, clientId: string | null, ruleId: string): Promise<ReminderList> {
    const id = await this.writableClient(actor, clientId);
    const row = await this.rule(actor.orgId, id, ruleId);
    if (row.source === 'plan') throw conflict('Los recordatorios del plan no se borran: se apagan.');
    await this.db
      .tx()
      .delete(reminderRules)
      .where(and(eq(reminderRules.organizationId, actor.orgId), eq(reminderRules.id, row.id)));
    return this.list(actor.orgId, id);
  }

  // ---------------------------------------------------------------------------
  // Del plan y la rutina
  // ---------------------------------------------------------------------------

  private async plannedItems(orgId: string, clientId: string): Promise<PlannedItem[]> {
    const items: PlannedItem[] = [];
    const plan = await this.plans.activeFor(orgId, clientId);
    for (const m of plan?.meals ?? [])
      if (m.scheduledTime) items.push({ itemType: 'meal', refId: m.id, title: m.name, timeOfDay: m.scheduledTime, daysOfWeek: m.daysOfWeek });
    const today = dateInZone(await this.timeZone(orgId));
    for (const s of await this.records.scheduledMedications(orgId, clientId, today, today))
      if (s.scheduledTime && s.isActive && (!s.endedOn || s.endedOn >= today))
        items.push({ itemType: 'supplement', refId: s.id, title: s.name, timeOfDay: s.scheduledTime, daysOfWeek: s.daysOfWeek });
    const routine = await this.routines.activeFor(orgId, clientId);
    for (const s of routine?.sessions ?? [])
      if (s.scheduledTime && s.daysOfWeek > 0) items.push({ itemType: 'workout', refId: s.id, title: s.name, timeOfDay: s.scheduledTime, daysOfWeek: s.daysOfWeek });
    return items;
  }

  /**
   * Deja los recordatorios del plan iguales a lo vigente: uno por comida,
   * suplemento o sesión con hora. Si el cliente había apagado o retrasado el
   * de una comida con el mismo nombre en la versión anterior, se conserva.
   * Uso interno: quien llama ya verificó el acceso.
   */
  async syncFromPlans(orgId: string, clientId: string): Promise<void> {
    const tx = this.db.tx();
    const items = await this.plannedItems(orgId, clientId);
    const existing = (await this.rows(orgId, clientId)).filter((r) => r.source === 'plan');
    const byRef = new Map(existing.map((r) => [r.refId, r]));
    const byName = new Map<string, RuleRow>();
    for (const r of existing) if (!items.some((i) => i.refId === r.refId)) byName.set(`${r.itemType}:${r.title.trim().toLowerCase()}`, r);
    const tz = await this.timeZone(orgId);
    const keep = new Set<string>();

    for (const item of items) {
      const same = byRef.get(item.refId);
      const previous = same ?? byName.get(`${item.itemType}:${item.title.trim().toLowerCase()}`);
      const isActive = previous?.isActive ?? true;
      const graceMinutes = previous?.graceMinutes ?? 0;
      const next = isActive ? nextReminderFire({ ...item, graceMinutes }, tz) : null;
      if (previous) {
        keep.add(previous.id);
        if (previous.refId !== item.refId) byName.delete(`${item.itemType}:${item.title.trim().toLowerCase()}`);
        // Si ya existía para esta misma comida y no cambió el plan, se respeta la hora ajustada.
        const timeOfDay = same ? same.timeOfDay : item.timeOfDay;
        const daysOfWeek = same ? same.daysOfWeek : item.daysOfWeek;
        await tx
          .update(reminderRules)
          .set({
            refId: item.refId,
            title: item.title,
            timeOfDay,
            daysOfWeek,
            nextFireAt: isActive ? (nextReminderFire({ timeOfDay, daysOfWeek, graceMinutes }, tz)?.fireAt ?? null) : null,
          })
          .where(and(eq(reminderRules.organizationId, orgId), eq(reminderRules.id, previous.id)));
      } else {
        await tx.insert(reminderRules).values({
          organizationId: orgId,
          clientId,
          itemType: item.itemType,
          refId: item.refId,
          title: item.title,
          timeOfDay: item.timeOfDay,
          daysOfWeek: item.daysOfWeek,
          graceMinutes,
          source: 'plan',
          isActive,
          nextFireAt: next?.fireAt ?? null,
        });
      }
    }
    const stale = existing.filter((r) => !keep.has(r.id)).map((r) => r.id);
    for (const id of stale) await tx.delete(reminderRules).where(and(eq(reminderRules.organizationId, orgId), eq(reminderRules.id, id)));
  }

  // ---------------------------------------------------------------------------
  // Trabajador
  // ---------------------------------------------------------------------------

  /**
   * Manda los recordatorios que ya tocaban (todas las organizaciones, rol
   * sn_system) y corre cada uno a su próxima hora. Devuelve cuántos avisos creó.
   */
  async fireDue(now: Date = new Date()): Promise<number> {
    let created = 0;
    for (;;) {
      const { count, sent } = await this.db.asSystem(async (tx) => {
        const res = await tx.execute<{ organization_id: string; id: string }>(sql`
          SELECT organization_id, id FROM ${reminderRules}
           WHERE is_active AND next_fire_at <= ${now}
           ORDER BY next_fire_at
           LIMIT ${BATCH}
           FOR UPDATE SKIP LOCKED`);
        if (!res.rows.length) return { count: 0, sent: 0 };
        const rows = await tx
          .select()
          .from(reminderRules)
          .where(sql`(${reminderRules.organizationId}, ${reminderRules.id}) IN (${sql.join(
            res.rows.map((r) => sql`(${r.organization_id}::uuid, ${r.id}::uuid)`),
            sql`, `,
          )})`);
        let sent = 0;
        const byOrg = new Map<string, RuleRow[]>();
        for (const r of rows) byOrg.set(r.organizationId, [...(byOrg.get(r.organizationId) ?? []), r]);
        for (const [orgId, orgRules] of byOrg) {
          const org = await this.organizations.getAccessInfo(orgId);
          const tz = org?.timezone ?? 'America/Costa_Rica';
          const orgOk = !!org && organizationAccess(org.status) === 'ok';
          const targets = await this.clients.portalTargets(
            orgId,
            orgRules.map((r) => r.clientId),
          );
          for (const r of orgRules) {
            const target = targets.get(r.clientId);
            const fireAt = r.nextFireAt!;
            const fresh = now.getTime() - fireAt.getTime() <= STALE_MS;
            if (orgOk && fresh && target?.userId && target.status === 'active') {
              const date = reminderDateOf(fireAt, r.graceMinutes, tz);
              // Cada recordatorio en su savepoint: si uno falla, se registra, se corre a su
              // próxima hora igual y los demás del lote (de todas las organizaciones) siguen.
              try {
                const ok = await this.db.savepoint(async () => {
                  if (await this.alreadyDone(r, date)) return false;
                  const { body, url } = messageFor(r);
                  return this.notifications.notify({
                    orgId,
                    userId: target.userId!,
                    clientId: r.clientId,
                    category: 'reminders',
                    title: r.title,
                    body,
                    url,
                    dedupeKey: `reminder:${r.id}:${date}`,
                  });
                });
                if (ok) sent++;
              } catch (err) {
                this.logger.error(`No se pudo mandar un recordatorio: ${safeErrorSummary(err)}`);
              }
            }
            let next: ReturnType<typeof nextReminderFire> = null;
            try {
              next = nextReminderFire(r, tz, now.getTime() > fireAt.getTime() ? now : fireAt);
            } catch (err) {
              // Una regla que no se puede calcular se apaga (next_fire_at NULL) en vez de repetirse cada minuto.
              this.logger.error(`Un recordatorio no tiene próxima hora: ${safeErrorSummary(err)}`);
            }
            await tx
              .update(reminderRules)
              .set({ nextFireAt: next?.fireAt ?? null, lastFiredAt: now })
              .where(and(eq(reminderRules.organizationId, orgId), eq(reminderRules.id, r.id)));
          }
        }
        return { count: rows.length, sent };
      });
      created += sent;
      if (count < BATCH) return created;
    }
  }

  private async alreadyDone(r: RuleRow, date: string): Promise<boolean> {
    try {
      switch (r.itemType) {
        case 'meal':
        case 'supplement':
          return await this.checklist.isDone(r.organizationId, r.clientId, date, r.itemType, r.refId);
        case 'water':
          return await this.checklist.isDone(r.organizationId, r.clientId, date, 'water', null);
        case 'workout':
          return r.refId ? await this.workouts.isLogged(r.organizationId, r.clientId, r.refId, date) : false;
        default:
          return false;
      }
    } catch (err) {
      this.logger.warn(`No se pudo revisar si la casilla estaba marcada: ${safeErrorSummary(err)}`);
      return false;
    }
  }
}
