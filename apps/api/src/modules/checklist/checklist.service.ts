import { HttpStatus, Injectable, OnModuleInit } from '@nestjs/common';
import {
  ADHERENCE_FORMULA_VERSION,
  ADHERENCE_MAX_RANGE_DAYS,
  AdherenceDay,
  AdherenceQuery,
  AdherenceReport,
  addDaysIso,
  adherenceScore,
  CHECKLIST_BACKFILL_DAYS,
  ChecklistDay,
  ChecklistEntry,
  ChecklistFood,
  ChecklistItemType,
  ChecklistMark,
  ChecklistStatus,
  ChecklistUnmark,
  coveringSpan,
  dateInZone,
  type DayCounts,
  daysBetween,
  ERROR_CODES,
  hasWeekday,
  type MealPlan,
  WaterInput,
  weekdayMondayZero,
  type ClientAdherenceSummary,
} from '@sn/shared';
import { and, AnyColumn, asc, between, eq, inArray, SQL, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { uuidv7 } from '../../common/ids';
import { DatabaseService } from '../../database/database.service';
import { ExportRow, forExport } from '../../database/export-rows';
import { checklistEntries, dailyAdherence } from '../../database/schema';
import { ClientsService } from '../clients/clients.service';
import { MealPlansService, type PlanSchedule, type PublishedPlanSpan } from '../nutrition/meal-plans.service';
import { OrganizationsService } from '../platform/organizations.service';
import { medicationOnDay, RecordsService, type ScheduledMedication } from '../records/records.service';
import { type WorkoutDayCounts, WorkoutsService } from '../training/workouts.service';

type EntryRow = Pick<typeof checklistEntries.$inferSelect, 'id' | 'itemType' | 'refId' | 'status' | 'mealOptionId' | 'quantityMl' | 'note' | 'recordedAt'>;

/** Lo que define un día: la fecha y el plan que lo cubre (completo), si hay. */
interface DayPlan {
  date: string;
  today: string;
  span: PublishedPlanSpan | null;
  plan: MealPlan | null;
  nextPlanFrom: string | null;
  /** Sesiones de entrenamiento planificadas y hechas ese día (D68). */
  workouts: WorkoutDayCounts;
  /** Medicamentos y suplementos que van ese día, con o sin plan (D156). */
  supplements: ScheduledMedication[];
  /** Los demás activos (sin días o que no tocan ese día), solo para mostrarlos (D163). */
  otherMedications: ChecklistDay['otherMedications'];
}

const invalid = (fields: Record<string, string>) => new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Revisá los datos marcados.', fields);
const conflict = (message: string) => new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, message);

const entryOf = (e: EntryRow): ChecklistEntry => ({
  status: e.status as ChecklistStatus,
  optionId: e.mealOptionId ?? null,
  note: e.note ?? null,
  recordedAt: e.recordedAt.toISOString(),
});

/**
 * Checklist diario del cliente y su resumen de adherencia.
 *
 * Solo se guarda lo que el cliente marca; lo pendiente sale del plan que
 * cubre ese día. En cada marca se recalcula la fila del día en
 * daily_adherence, que es lo único que leen la tendencia y los reportes. Los
 * días con plan en que el cliente no marcó nada no tienen fila: la consulta
 * de adherencia los completa con lo planificado y nada cumplido (D58).
 * Las sesiones de entrenamiento cuentan en la misma nota: al registrar una,
 * el módulo de entrenamiento avisa y aquí se recalcula ese día (D68).
 */
@Injectable()
export class ChecklistService implements OnModuleInit {
  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly plans: MealPlansService,
    private readonly organizations: OrganizationsService,
    private readonly workouts: WorkoutsService,
    private readonly records: RecordsService,
  ) {}

  onModuleInit(): void {
    this.workouts.onWorkoutChanged((orgId, clientId, date) => this.recomputeDay(orgId, clientId, date));
  }

  /** Vuelve a calcular el resumen de un día (lo llama el registro de entrenamiento, dentro de su transacción). */
  /** Exportación (módulo privacy): todo lo marcado y el cumplimiento de cada día. */
  async exportData(orgId: string, clientId: string): Promise<{ marcas: ExportRow[]; cumplimiento_diario: ExportRow[] }> {
    const tx = this.db.tx();
    const marks = await tx
      .select()
      .from(checklistEntries)
      .where(and(eq(checklistEntries.organizationId, orgId), eq(checklistEntries.clientId, clientId)))
      .orderBy(asc(checklistEntries.entryDate), asc(checklistEntries.recordedAt));
    const days = await tx
      .select()
      .from(dailyAdherence)
      .where(and(eq(dailyAdherence.organizationId, orgId), eq(dailyAdherence.clientId, clientId)))
      .orderBy(asc(dailyAdherence.day));
    return { marcas: forExport(marks), cumplimiento_diario: forExport(days) };
  }

  async recomputeDay(orgId: string, clientId: string, date: string): Promise<void> {
    // El mismo candado del día que las marcas: si no, un entrenamiento y un vaso de agua
    // al mismo tiempo dejan daily_adherence con lo de solo uno de los dos.
    await this.lockDay(clientId, date);
    await this.afterWrite(orgId, clientId, await this.dayPlan(orgId, clientId, date));
  }

  // ---------------------------------------------------------------------------
  // Portal del cliente
  // ---------------------------------------------------------------------------

  private clientOf(actor: Actor): string {
    if (actor.kind !== 'client' || !actor.clientId) throw ApiError.forbidden();
    return actor.clientId;
  }

  async dayForClient(actor: Actor, date?: string): Promise<ChecklistDay> {
    const clientId = this.clientOf(actor);
    const dayPlan = await this.dayPlan(actor.orgId, clientId, date);
    return this.assemble(dayPlan, await this.entries(actor.orgId, clientId, dayPlan.date), true);
  }

  async mark(actor: Actor, input: ChecklistMark): Promise<ChecklistDay> {
    const clientId = this.clientOf(actor);
    // Los suplementos y medicamentos no dependen del plan (D156); las comidas sí.
    await this.lockDay(clientId, input.date);
    const dayPlan = await this.editableDay(actor.orgId, clientId, input.date, { requirePlan: input.itemType === 'meal' });
    const ref = this.findRef(dayPlan, input.itemType, input.refId);
    if (input.optionId && !ref.optionIds.includes(input.optionId)) throw invalid({ optionId: 'Esa opción no es de esta comida.' });

    const optionId = input.status === 'done' ? (input.optionId ?? null) : null;
    await this.upsertMark(actor, clientId, dayPlan, input.itemType, input.refId, input.status, optionId, input.note ?? null);
    // La comida entera reemplaza los checks por alimento (D163).
    if (input.itemType === 'meal') await this.clearFoods(actor.orgId, clientId, input.date, this.mealItemIds(dayPlan, input.refId));
    return this.afterWrite(actor.orgId, clientId, dayPlan);
  }

  async unmark(actor: Actor, input: ChecklistUnmark): Promise<ChecklistDay> {
    const clientId = this.clientOf(actor);
    await this.lockDay(clientId, input.date);
    const dayPlan = await this.editableDay(actor.orgId, clientId, input.date, { requirePlan: false });
    await this.db
      .tx()
      .delete(checklistEntries)
      .where(
        and(
          eq(checklistEntries.organizationId, actor.orgId),
          eq(checklistEntries.clientId, clientId),
          eq(checklistEntries.entryDate, input.date),
          eq(checklistEntries.itemType, input.itemType),
          eq(checklistEntries.refId, input.refId),
        ),
      );
    if (input.itemType === 'meal' && dayPlan.plan) await this.clearFoods(actor.orgId, clientId, input.date, this.mealItemIds(dayPlan, input.refId));
    return this.afterWrite(actor.orgId, clientId, dayPlan);
  }

  /**
   * Check de un alimento (D163). Los checks por alimento solo se guardan
   * mientras la comida no está cumplida: al completar la opción se cambian por
   * la marca de la comida con esa opción, y al desmarcar un alimento de una
   * comida cumplida vuelve a quedar con los demás marcados. Marcar un alimento
   * de otra opción deja solo esa opción.
   */
  async toggleFood(actor: Actor, input: ChecklistFood): Promise<ChecklistDay> {
    const clientId = this.clientOf(actor);
    await this.lockDay(clientId, input.date);
    const dayPlan = await this.editableDay(actor.orgId, clientId, input.date);
    const wd = weekdayMondayZero(dayPlan.date);
    const meal = dayPlan.plan!.meals.find((m) => m.id === input.mealId && hasWeekday(m.daysOfWeek, wd));
    if (!meal) throw ApiError.notFound('Esa comida no está en tu plan de ese día.');
    const option = meal.options.find((o) => o.items.some((i) => i.id === input.itemId));
    if (!option) throw ApiError.notFound('Ese alimento no es de esta comida.');

    const mealItemIds = meal.options.flatMap((o) => o.items.map((i) => i.id));
    const optionItemIds = option.items.map((i) => i.id);
    const current = await this.entries(actor.orgId, clientId, input.date);
    const mealEntry = current.find((e) => e.itemType === 'meal' && e.refId === meal.id);
    const next = new Set<string>(
      mealEntry?.status === 'done'
        ? mealEntry.mealOptionId === option.id
          ? optionItemIds
          : []
        : current.filter((e) => e.itemType === 'food' && e.refId && optionItemIds.includes(e.refId)).map((e) => e.refId!),
    );
    if (input.checked) next.add(input.itemId);
    else next.delete(input.itemId);

    await this.clearFoods(actor.orgId, clientId, input.date, mealItemIds);
    if (next.size === optionItemIds.length) {
      await this.upsertMark(actor, clientId, dayPlan, 'meal', meal.id, 'done', option.id, mealEntry?.status === 'done' ? (mealEntry.note ?? null) : null);
    } else {
      if (mealEntry) {
        await this.db
          .tx()
          .delete(checklistEntries)
          .where(
            and(
              eq(checklistEntries.organizationId, actor.orgId),
              eq(checklistEntries.clientId, clientId),
              eq(checklistEntries.entryDate, input.date),
              eq(checklistEntries.itemType, 'meal'),
              eq(checklistEntries.refId, meal.id),
            ),
          );
      }
      for (const itemId of optionItemIds.filter((id) => next.has(id))) {
        await this.upsertMark(actor, clientId, dayPlan, 'food', itemId, 'done', option.id, null);
      }
    }
    return this.afterWrite(actor.orgId, clientId, dayPlan);
  }

  /** Una marca a la vez por cliente y día: los checks seguidos no se pisan (D163). */
  private async lockDay(clientId: string, date: string): Promise<void> {
    await this.db.tx().execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`checklist:${clientId}:${date}`}))`);
  }

  /** Las líneas de todas las opciones de una comida del plan del día. */
  private mealItemIds(dayPlan: DayPlan, mealId: string): string[] {
    const meal = dayPlan.plan?.meals.find((m) => m.id === mealId);
    return meal ? meal.options.flatMap((o) => o.items.map((i) => i.id)) : [];
  }

  /** Quita los checks por alimento de esas líneas. */
  private async clearFoods(orgId: string, clientId: string, date: string, itemIds: string[]): Promise<void> {
    if (!itemIds.length) return;
    await this.db
      .tx()
      .delete(checklistEntries)
      .where(
        and(
          eq(checklistEntries.organizationId, orgId),
          eq(checklistEntries.clientId, clientId),
          eq(checklistEntries.entryDate, date),
          eq(checklistEntries.itemType, 'food'),
          inArray(checklistEntries.refId, itemIds),
        ),
      );
  }

  /** Guarda (o reemplaza) la marca de una comida, un suplemento o un alimento. */
  private async upsertMark(
    actor: Actor,
    clientId: string,
    dayPlan: DayPlan,
    itemType: ChecklistItemType | 'food',
    refId: string,
    status: ChecklistStatus,
    optionId: string | null,
    note: string | null,
  ): Promise<void> {
    await this.db
      .tx()
      .insert(checklistEntries)
      .values({
        organizationId: actor.orgId,
        id: uuidv7(),
        entryDate: dayPlan.date,
        clientId,
        itemType,
        refId,
        planId: dayPlan.span?.id ?? null,
        status,
        mealOptionId: optionId,
        note,
        recordedBy: actor.userId,
      })
      .onConflictDoUpdate({
        target: [checklistEntries.organizationId, checklistEntries.clientId, checklistEntries.entryDate, checklistEntries.itemType, checklistEntries.refId],
        targetWhere: sql`item_type <> 'water'`,
        set: {
          status,
          mealOptionId: optionId,
          note,
          planId: dayPlan.span?.id ?? null,
          recordedAt: sql`now()`,
          recordedBy: actor.userId,
        },
      });
  }

  async addWater(actor: Actor, input: WaterInput): Promise<ChecklistDay> {
    const clientId = this.clientOf(actor);
    await this.lockDay(clientId, input.date);
    const dayPlan = await this.editableDay(actor.orgId, clientId, input.date, { requirePlan: false });
    await this.db
      .tx()
      .insert(checklistEntries)
      .values({
        organizationId: actor.orgId,
        id: uuidv7(),
        entryDate: input.date,
        clientId,
        itemType: 'water',
        planId: dayPlan.span?.id ?? null,
        quantityMl: input.quantityMl,
        recordedBy: actor.userId,
      });
    return this.afterWrite(actor.orgId, clientId, dayPlan);
  }

  async removeWater(actor: Actor, date: string, id: string): Promise<ChecklistDay> {
    const clientId = this.clientOf(actor);
    await this.lockDay(clientId, date);
    const dayPlan = await this.editableDay(actor.orgId, clientId, date, { requirePlan: false });
    const deleted = await this.db
      .tx()
      .delete(checklistEntries)
      .where(
        and(
          eq(checklistEntries.organizationId, actor.orgId),
          eq(checklistEntries.clientId, clientId),
          eq(checklistEntries.entryDate, date),
          eq(checklistEntries.id, id),
          eq(checklistEntries.itemType, 'water'),
        ),
      )
      .returning({ id: checklistEntries.id });
    if (!deleted.length) throw ApiError.notFound('No encontramos ese registro de agua.');
    return this.afterWrite(actor.orgId, clientId, dayPlan);
  }

  async adherenceForClient(actor: Actor, query: AdherenceQuery): Promise<AdherenceReport> {
    return this.report(actor.orgId, this.clientOf(actor), query);
  }

  // ---------------------------------------------------------------------------
  // Profesional (solo lectura)
  // ---------------------------------------------------------------------------

  async dayForMember(actor: Actor, clientId: string, date?: string): Promise<ChecklistDay> {
    await this.clients.assertAccess(actor, clientId);
    const dayPlan = await this.dayPlan(actor.orgId, clientId, date);
    return this.assemble(dayPlan, await this.entries(actor.orgId, clientId, dayPlan.date), false);
  }

  async adherenceForMember(actor: Actor, clientId: string, query: AdherenceQuery): Promise<AdherenceReport> {
    await this.clients.assertAccess(actor, clientId);
    return this.report(actor.orgId, clientId, query);
  }

  // ---------------------------------------------------------------------------
  // Reportes (los llama ReportsService, que ya revisó el acceso)
  // ---------------------------------------------------------------------------

  /** El cumplimiento día por día de un rango, como lo ve el profesional. */
  adherenceBetween(orgId: string, clientId: string, query: AdherenceQuery): Promise<AdherenceReport> {
    return this.report(orgId, clientId, query);
  }

  /**
   * Para el resumen de clientes, de una vez para toda la página: promedio de
   * los días con registro del período y sesiones hechas (D84). Lee solo
   * daily_adherence por su llave primaria.
   */
  async summaries(orgId: string, clientIds: readonly string[], from: string, to: string): Promise<Map<string, ClientAdherenceSummary>> {
    const out = new Map<string, ClientAdherenceSummary>();
    if (!clientIds.length || from > to) return out;
    const result = await this.db.tx().execute<{ client_id: string; avg: string | null; days: number; wp: number; wd: number }>(sql`
      SELECT client_id, round(avg(score_pct), 1) AS avg, count(*)::int AS days,
             coalesce(sum(workouts_planned), 0)::int AS wp, coalesce(sum(workouts_done), 0)::int AS wd
        FROM ${dailyAdherence}
       WHERE organization_id = ${orgId}::uuid
         AND client_id = ANY(string_to_array(${clientIds.join(',')}, ',')::uuid[])
         AND day BETWEEN ${from}::date AND ${to}::date
       GROUP BY client_id`);
    for (const r of result.rows) {
      out.set(r.client_id, { averagePct: r.avg === null ? null : Number(r.avg), daysRecorded: r.days, workoutsPlanned: r.wp, workoutsDone: r.wd });
    }
    return out;
  }

  /**
   * Promedio del cumplimiento de varios clientes entre dos fechas: primero el
   * promedio de cada cliente y después el de todos (cada cliente pesa igual).
   * `clientCondition` recibe la columna client_id y da el alcance.
   */
  async averageAcross(orgId: string, from: string, to: string, clientCondition: (clientIdColumn: AnyColumn) => SQL): Promise<{ averagePct: number | null; clients: number }> {
    if (from > to) return { averagePct: null, clients: 0 };
    const result = await this.db.tx().execute<{ avg: string | null; n: number }>(sql`
      SELECT round(avg(client_avg), 1) AS avg, count(*)::int AS n FROM (
        SELECT avg(score_pct) AS client_avg FROM ${dailyAdherence}
         WHERE ${dailyAdherence.organizationId} = ${orgId}::uuid
           AND ${dailyAdherence.day} BETWEEN ${from}::date AND ${to}::date
           AND ${dailyAdherence.scorePct} IS NOT NULL
           AND ${clientCondition(dailyAdherence.clientId)}
         GROUP BY ${dailyAdherence.clientId}) t`);
    const row = result.rows[0];
    return { averagePct: row?.avg == null ? null : Number(row.avg), clients: row?.n ?? 0 };
  }

  // ---------------------------------------------------------------------------
  // Día
  // ---------------------------------------------------------------------------

  /**
   * ¿Ya está marcada esa casilla ese día? Para los recordatorios: una comida o
   * un suplemento marcado (comido o no) no se recuerda, y el agua no se
   * recuerda si ya llegó a la meta del plan vigente. Uso interno.
   */
  async isDone(orgId: string, clientId: string, date: string, itemType: 'meal' | 'supplement' | 'water', refId: string | null): Promise<boolean> {
    const tx = this.db.tx();
    if (itemType === 'water') {
      const plan = await this.plans.activeFor(orgId, clientId);
      const goal = plan?.waterGoalMl ?? null;
      if (!goal) return false;
      const [row] = await tx
        .select({ total: sql<number>`coalesce(sum(${checklistEntries.quantityMl}), 0)::int` })
        .from(checklistEntries)
        .where(
          and(
            eq(checklistEntries.organizationId, orgId),
            eq(checklistEntries.clientId, clientId),
            eq(checklistEntries.entryDate, date),
            eq(checklistEntries.itemType, 'water'),
          ),
        );
      return (row?.total ?? 0) >= goal;
    }
    if (!refId) return false;
    const [row] = await tx
      .select({ id: checklistEntries.id })
      .from(checklistEntries)
      .where(
        and(
          eq(checklistEntries.organizationId, orgId),
          eq(checklistEntries.clientId, clientId),
          eq(checklistEntries.entryDate, date),
          eq(checklistEntries.itemType, itemType),
          eq(checklistEntries.refId, refId),
        ),
      )
      .limit(1);
    return !!row;
  }

  private async timeZone(orgId: string): Promise<string> {
    const org = await this.organizations.getAccessInfo(orgId);
    return org?.timezone ?? 'America/Costa_Rica';
  }

  /** El plan que cubre el día (completo) y, si no hay, cuándo empieza el siguiente. */
  private async dayPlan(orgId: string, clientId: string, date?: string): Promise<DayPlan> {
    const timeZone = await this.timeZone(orgId);
    const today = dateInZone(timeZone);
    const day = date ?? today;
    // Un año hacia adelante alcanza para avisar cuándo empieza un plan ya publicado.
    const spans = await this.plans.publishedBetween(orgId, clientId, day, addDaysIso(day, 366));
    const span = coveringSpan(spans, day, timeZone);
    const plan = span ? await this.plans.loadPublished(orgId, clientId, span.id) : null;
    const next = span
      ? null
      : (spans
          .filter((s) => s.validFrom > day && !s.archivedAt)
          .map((s) => s.validFrom)
          .sort()[0] ?? null);
    const workouts = (await this.workouts.adherenceCounts(orgId, clientId, day, day, timeZone)).get(day)!;
    const supplements = (await this.records.scheduledMedications(orgId, clientId, day, day)).filter((m) => medicationOnDay(m, day));
    const onDay = new Set(supplements.map((m) => m.id));
    const otherMedications = (await this.records.activeMedications(orgId, clientId))
      .filter((m) => !onDay.has(m.id))
      .map((m) => ({ id: m.id, kind: m.kind, name: m.name, dose: m.dose, frequency: m.frequency, timingNote: m.timingNote, daysOfWeek: m.daysOfWeek }));
    return { date: day, today, span: plan ? span : null, plan, nextPlanFrom: next, workouts, supplements, otherMedications };
  }

  /** Un día que el cliente puede completar: hoy o hasta CHECKLIST_BACKFILL_DAYS atrás. */
  private async editableDay(orgId: string, clientId: string, date: string, opts: { requirePlan?: boolean } = {}): Promise<DayPlan> {
    const dayPlan = await this.dayPlan(orgId, clientId, date);
    const back = daysBetween(date, dayPlan.today);
    if (back < 0) throw invalid({ date: 'Todavía no llega ese día.' });
    if (back > CHECKLIST_BACKFILL_DAYS) throw invalid({ date: `Solo podés completar hoy y los ${CHECKLIST_BACKFILL_DAYS} días anteriores.` });
    if ((opts.requirePlan ?? true) && !dayPlan.span) throw conflict('No tenés un plan vigente ese día.');
    return dayPlan;
  }

  /** La comida del plan o el suplemento de ese día (y las opciones de la comida). */
  private findRef(dayPlan: DayPlan, itemType: ChecklistItemType, refId: string): { optionIds: string[] } {
    const wd = weekdayMondayZero(dayPlan.date);
    if (itemType === 'meal') {
      const meal = dayPlan.plan!.meals.find((m) => m.id === refId && hasWeekday(m.daysOfWeek, wd));
      if (!meal) throw ApiError.notFound('Esa comida no está en tu plan de ese día.');
      return { optionIds: meal.options.map((o) => o.id) };
    }
    if (!dayPlan.supplements.some((s) => s.id === refId)) throw ApiError.notFound('Ese suplemento no te toca ese día.');
    return { optionIds: [] };
  }

  /** Lo marcado ese día (una partición, índice por cliente y fecha). */
  private entries(orgId: string, clientId: string, date: string): Promise<EntryRow[]> {
    return this.db
      .tx()
      .select({
        id: checklistEntries.id,
        itemType: checklistEntries.itemType,
        refId: checklistEntries.refId,
        status: checklistEntries.status,
        mealOptionId: checklistEntries.mealOptionId,
        quantityMl: checklistEntries.quantityMl,
        note: checklistEntries.note,
        recordedAt: checklistEntries.recordedAt,
      })
      .from(checklistEntries)
      .where(and(eq(checklistEntries.organizationId, orgId), eq(checklistEntries.clientId, clientId), eq(checklistEntries.entryDate, date)))
      .orderBy(asc(checklistEntries.recordedAt));
  }

  private assemble(dayPlan: DayPlan, entries: readonly EntryRow[], forClient: boolean): ChecklistDay {
    const wd = weekdayMondayZero(dayPlan.date);
    const byRef = new Map<string, EntryRow>();
    for (const e of entries) if (e.itemType !== 'water' && e.refId) byRef.set(`${e.itemType}:${e.refId}`, e);
    const plan = dayPlan.plan;

    const meals = (plan?.meals ?? [])
      .filter((m) => hasWeekday(m.daysOfWeek, wd))
      .map((m) => {
        const e = byRef.get(`meal:${m.id}`);
        const checkedItems = e ? [] : m.options.flatMap((o) => o.items.filter((i) => byRef.has(`food:${i.id}`)).map((i) => i.id));
        return {
          id: m.id,
          name: m.name,
          mealType: m.mealType,
          scheduledTime: m.scheduledTime,
          instructions: m.instructions,
          exchanges: m.exchanges,
          exchangeTotals: m.exchangeTotals,
          options: m.options,
          entry: e ? entryOf(e) : null,
          checkedItems,
        };
      });
    const supplements = dayPlan.supplements.map((s) => {
      const e = byRef.get(`supplement:${s.id}`);
      return { id: s.id, kind: s.kind, name: s.name, dose: s.dose, timingNote: s.timingNote, scheduledTime: s.scheduledTime, entry: e ? entryOf(e) : null };
    });
    const water = entries
      .filter((e) => e.itemType === 'water')
      .map((e) => ({ id: e.id, quantityMl: e.quantityMl ?? 0, recordedAt: e.recordedAt.toISOString() }));

    const counts: DayCounts = {
      mealsPlanned: meals.length,
      mealsDone: meals.filter((m) => m.entry?.status === 'done').length,
      supplementsPlanned: supplements.length,
      supplementsDone: supplements.filter((s) => s.entry?.status === 'done').length,
      waterGoalMl: plan?.waterGoalMl ?? 0,
      waterMl: water.reduce((s, w) => s + w.quantityMl, 0),
      workoutsPlanned: dayPlan.workouts.workoutsPlanned,
      workoutsDone: dayPlan.workouts.workoutsDone,
    };
    const back = daysBetween(dayPlan.date, dayPlan.today);

    return {
      date: dayPlan.date,
      today: dayPlan.today,
      editable: forClient && back >= 0 && back <= CHECKLIST_BACKFILL_DAYS,
      plan: plan
        ? {
            id: plan.id,
            title: plan.title,
            version: plan.version,
            notes: plan.notes,
            energyKcal: plan.energyKcal,
            proteinG: plan.proteinG,
            carbsG: plan.carbsG,
            fatG: plan.fatG,
          }
        : null,
      nextPlanFrom: dayPlan.nextPlanFrom,
      meals,
      supplements,
      otherMedications: dayPlan.otherMedications,
      water: { goalMl: counts.waterGoalMl, totalMl: counts.waterMl, entries: water },
      summary: this.summary(dayPlan.date, dayPlan.today, plan?.id ?? null, dayPlan.workouts.routineId, counts, entries.length > 0 || counts.workoutsDone > 0),
    };
  }

  private summary(day: string, today: string, mealPlanId: string | null, routineId: string | null, c: DayCounts, recorded: boolean): AdherenceDay {
    return {
      day,
      mealPlanId,
      routineId,
      mealsPlanned: c.mealsPlanned,
      mealsDone: c.mealsDone,
      supplementsPlanned: c.supplementsPlanned,
      supplementsDone: c.supplementsDone,
      waterGoalMl: c.waterGoalMl,
      waterMl: c.waterMl,
      workoutsPlanned: c.workoutsPlanned,
      workoutsDone: c.workoutsDone,
      scorePct: adherenceScore(c),
      recorded,
      isToday: day === today,
    };
  }

  /** Tras cada marca: vuelve a leer el día y guarda su resumen en daily_adherence. */
  private async afterWrite(orgId: string, clientId: string, dayPlan: DayPlan): Promise<ChecklistDay> {
    const day = this.assemble(dayPlan, await this.entries(orgId, clientId, dayPlan.date), true);
    const s = day.summary;
    const values = {
      mealPlanId: s.mealPlanId,
      mealsPlanned: s.mealsPlanned,
      mealsDone: s.mealsDone,
      supplementsPlanned: s.supplementsPlanned,
      supplementsDone: s.supplementsDone,
      waterGoalMl: s.waterGoalMl,
      waterMl: s.waterMl,
      routineId: s.routineId,
      workoutsPlanned: s.workoutsPlanned,
      workoutsDone: s.workoutsDone,
      scorePct: s.scorePct,
      scoreFormula: ADHERENCE_FORMULA_VERSION,
      updatedAt: sql`now()`,
    };
    await this.db
      .tx()
      .insert(dailyAdherence)
      .values({ organizationId: orgId, clientId, day: dayPlan.date, ...values })
      .onConflictDoUpdate({ target: [dailyAdherence.organizationId, dailyAdherence.clientId, dailyAdherence.day], set: values });
    return day;
  }

  // ---------------------------------------------------------------------------
  // Adherencia por rango
  // ---------------------------------------------------------------------------

  private async report(orgId: string, clientId: string, query: AdherenceQuery): Promise<AdherenceReport> {
    if (daysBetween(query.from, query.to) + 1 > ADHERENCE_MAX_RANGE_DAYS) {
      throw invalid({ from: `Pedí como máximo ${ADHERENCE_MAX_RANGE_DAYS} días.` });
    }
    const timeZone = await this.timeZone(orgId);
    const today = dateInZone(timeZone);
    const to = query.to < today ? query.to : today;
    const base = { from: query.from, to: query.to, today, formula: ADHERENCE_FORMULA_VERSION };
    if (query.from > to) return { ...base, days: [], averagePct: null, daysCounted: 0 };

    const rows = await this.db
      .tx()
      .select()
      .from(dailyAdherence)
      .where(and(eq(dailyAdherence.organizationId, orgId), eq(dailyAdherence.clientId, clientId), between(dailyAdherence.day, query.from, to)))
      .orderBy(asc(dailyAdherence.day));
    const byDay = new Map(rows.map((r) => [r.day, r]));
    const spans = await this.plans.publishedBetween(orgId, clientId, query.from, to);
    const schedules = await this.plans.schedules(
      orgId,
      spans.map((s) => s.id),
    );
    const workouts = await this.workouts.adherenceCounts(orgId, clientId, query.from, to, timeZone);
    const medications = await this.records.scheduledMedications(orgId, clientId, query.from, to);

    const days: AdherenceDay[] = [];
    for (let day = query.from; day <= to; day = addDaysIso(day, 1)) {
      const row = byDay.get(day);
      if (row) {
        days.push({
          day,
          mealPlanId: row.mealPlanId ?? null,
          mealsPlanned: row.mealsPlanned,
          mealsDone: row.mealsDone,
          supplementsPlanned: row.supplementsPlanned,
          supplementsDone: row.supplementsDone,
          waterGoalMl: row.waterGoalMl,
          waterMl: row.waterMl,
          routineId: row.routineId ?? null,
          workoutsPlanned: row.workoutsPlanned,
          workoutsDone: row.workoutsDone,
          scorePct: row.scorePct ?? null,
          recorded: true,
          isToday: day === today,
        });
        continue;
      }
      const span = coveringSpan(spans, day, timeZone);
      const schedule: PlanSchedule | undefined = span ? schedules.get(span.id) : undefined;
      const wd = weekdayMondayZero(day);
      const w = workouts.get(day)!;
      const counts: DayCounts = {
        mealsPlanned: schedule ? schedule.mealDays.filter((m) => hasWeekday(m, wd)).length : 0,
        mealsDone: 0,
        supplementsPlanned: medications.filter((m) => medicationOnDay(m, day)).length,
        supplementsDone: 0,
        waterGoalMl: span?.waterGoalMl ?? 0,
        waterMl: 0,
        workoutsPlanned: w.workoutsPlanned,
        workoutsDone: 0,
      };
      days.push(this.summary(day, today, span?.id ?? null, w.routineId, counts, false));
    }

    const counted = days.filter((d) => !d.isToday && d.scorePct !== null);
    const averagePct = counted.length ? Math.round((counted.reduce((s, d) => s + d.scorePct!, 0) / counted.length) * 10) / 10 : null;
    return { ...base, days, averagePct, daysCounted: counted.length };
  }
}
