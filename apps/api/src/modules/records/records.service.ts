import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import {
  Condition,
  ConditionInput,
  ConditionUpdate,
  FOOD_ALERT_KINDS,
  hasWeekday,
  Intake,
  IntakeInput,
  Medication,
  MedicationInput,
  MedicationUpdate,
  type MealPlanSupplementInput,
  weekdayMondayZero,
} from '@sn/shared';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { DatabaseService } from '../../database/database.service';
import { ExportRow, forExport } from '../../database/export-rows';
import { clientConditions, clientConsents, clientDocuments, clientIntake, clientMedications, consentDocuments, consultations } from '../../database/schema';
import { ClientsService } from '../clients/clients.service';
import { CustomFieldsService } from '../clients/custom-fields.service';

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

function toCondition(r: typeof clientConditions.$inferSelect): Condition {
  return {
    id: r.id,
    kind: r.kind as Condition['kind'],
    name: r.name,
    code: r.code ?? null,
    severity: (r.severity as Condition['severity']) ?? null,
    relationship: r.relationship ?? null,
    details: r.details ?? null,
    onsetDate: r.onsetDate ?? null,
    resolvedAt: r.resolvedAt ?? null,
    isActive: r.isActive,
    createdAt: r.createdAt.toISOString(),
  };
}

function toMedication(r: typeof clientMedications.$inferSelect): Medication {
  return {
    id: r.id,
    kind: r.kind as Medication['kind'],
    name: r.name,
    dose: r.dose ?? null,
    frequency: r.frequency ?? null,
    reason: r.reason ?? null,
    timingNote: r.timingNote ?? null,
    scheduledTime: r.scheduledTime ? r.scheduledTime.slice(0, 5) : null,
    daysOfWeek: r.daysOfWeek ?? null,
    startedOn: r.startedOn ?? null,
    endedOn: r.endedOn ?? null,
    isActive: r.isActive,
    notes: r.notes ?? null,
    createdAt: r.createdAt.toISOString(),
  };
}

/** Copia a "set" solo las claves que vinieron (undefined = no se toca). */
function pick<T extends object, K extends keyof T>(input: T, keys: readonly K[]): Partial<Pick<T, K>> {
  const out: Partial<Pick<T, K>> = {};
  for (const k of keys) if (input[k] !== undefined) out[k] = input[k];
  return out;
}

const CONDITION_KEYS = ['kind', 'name', 'code', 'severity', 'relationship', 'details', 'onsetDate', 'resolvedAt', 'isActive'] as const;
const MEDICATION_KEYS = ['kind', 'name', 'dose', 'frequency', 'reason', 'timingNote', 'scheduledTime', 'daysOfWeek', 'startedOn', 'endedOn', 'isActive', 'notes'] as const;

/** Medicamento o suplemento que va en el checklist (tiene días). */
export type ScheduledMedication = Medication & { daysOfWeek: number };

/**
 * ¿Va en el checklist ese día? Tiene que tocar ese día de la semana, haber
 * empezado y no haber terminado; uno desactivado cuenta hasta su fecha de fin
 * (así los días pasados se siguen viendo como fueron).
 */
export function medicationOnDay(m: ScheduledMedication, day: string): boolean {
  if (!hasWeekday(m.daysOfWeek, weekdayMondayZero(day))) return false;
  if (m.startedOn && m.startedOn > day) return false;
  if (m.endedOn) return m.endedOn >= day;
  return m.isActive;
}

type MedicationsChangedListener = (orgId: string, clientId: string) => Promise<void>;

/**
 * Expediente clínico: objetivos y hábitos, condiciones y medicamentos.
 * Antes de tocar nada verifica que el actor atiende al cliente; los cambios
 * quedan en la bitácora por los disparadores de la base. No se borra nada:
 * una condición o un medicamento que ya no aplica se marca inactivo.
 */
@Injectable()
export class RecordsService {
  private readonly medicationListeners: MedicationsChangedListener[] = [];

  /** Otros módulos (recordatorios) se enteran cuando cambian los medicamentos y suplementos de un cliente. */
  onMedicationsChanged(listener: MedicationsChangedListener): void {
    this.medicationListeners.push(listener);
  }

  private async medicationsChanged(orgId: string, clientId: string): Promise<void> {
    for (const l of this.medicationListeners) await l(orgId, clientId);
  }

  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly customFields: CustomFieldsService,
  ) {}

  // ---------------------------------------------------------------------------
  // Objetivos, hábitos y preferencias
  // ---------------------------------------------------------------------------

  private async intakeRow(orgId: string, clientId: string) {
    const [row] = await this.db
      .tx()
      .select()
      .from(clientIntake)
      .where(and(eq(clientIntake.organizationId, orgId), eq(clientIntake.clientId, clientId)))
      .limit(1);
    return row ?? null;
  }

  /** Nivel de actividad del cliente para las fórmulas. Uso interno: quien llama ya verificó el acceso. */
  /**
   * Exportación (módulo privacy): todo el expediente del cliente, también lo
   * desactivado o retirado, y la lista de documentos con su archivo.
   */
  async exportData(
    orgId: string,
    clientId: string,
  ): Promise<{ sections: Record<string, ExportRow[] | ExportRow | null>; documents: { fileId: string; title: string; date: string }[] }> {
    const tx = this.db.tx();
    const [intake] = await tx.select().from(clientIntake).where(and(eq(clientIntake.organizationId, orgId), eq(clientIntake.clientId, clientId)));
    const conditions = await tx
      .select()
      .from(clientConditions)
      .where(and(eq(clientConditions.organizationId, orgId), eq(clientConditions.clientId, clientId)))
      .orderBy(asc(clientConditions.createdAt));
    const medications = await tx
      .select()
      .from(clientMedications)
      .where(and(eq(clientMedications.organizationId, orgId), eq(clientMedications.clientId, clientId)))
      .orderBy(asc(clientMedications.createdAt));
    const visits = await tx
      .select()
      .from(consultations)
      .where(and(eq(consultations.organizationId, orgId), eq(consultations.clientId, clientId)))
      .orderBy(asc(consultations.occurredAt));
    const docs = await tx
      .select()
      .from(clientDocuments)
      .where(and(eq(clientDocuments.organizationId, orgId), eq(clientDocuments.clientId, clientId)))
      .orderBy(asc(clientDocuments.createdAt));
    const consents = await tx
      .select({ consent: clientConsents, title: consentDocuments.title, version: consentDocuments.version, text: consentDocuments.bodyMd })
      .from(clientConsents)
      .innerJoin(consentDocuments, eq(consentDocuments.id, clientConsents.consentDocumentId))
      .where(and(eq(clientConsents.organizationId, orgId), eq(clientConsents.clientId, clientId)))
      .orderBy(asc(clientConsents.decidedAt));
    return {
      sections: {
        objetivos_y_habitos: intake ? forExport([intake])[0]! : null,
        condiciones: forExport(conditions),
        medicamentos: forExport(medications),
        consultas: forExport(visits),
        documentos: forExport(docs),
        consentimientos: consents.map((c) => ({ ...forExport([c.consent], ['ip', 'userAgent'])[0], documentTitle: c.title, documentVersion: c.version, documentText: c.text })),
      },
      documents: docs
        .filter((d) => !d.deletedAt)
        .map((d) => ({ fileId: d.fileId, title: d.title, date: (d.documentDate ?? d.createdAt.toISOString().slice(0, 10)) as string })),
    };
  }

  async activityLevel(orgId: string, clientId: string): Promise<Intake['activityLevel']> {
    const row = await this.intakeRow(orgId, clientId);
    return (row?.activityLevel as Intake['activityLevel']) ?? null;
  }

  /**
   * Códigos de alergias, intolerancias y restricciones activas del cliente,
   * para avisar al armar un plan. Uso interno: quien llama ya verificó el acceso.
   */
  async foodAlertCodes(orgId: string, clientId: string): Promise<string[]> {
    const rows = await this.db
      .tx()
      .selectDistinct({ code: clientConditions.code })
      .from(clientConditions)
      .where(
        and(
          eq(clientConditions.organizationId, orgId),
          eq(clientConditions.clientId, clientId),
          eq(clientConditions.isActive, true),
          inArray(clientConditions.kind, [...FOOD_ALERT_KINDS]),
          isNotNull(clientConditions.code),
        ),
      );
    return rows.map((r) => r.code).filter((c): c is string => !!c);
  }

  private toIntake(row: typeof clientIntake.$inferSelect | null): Intake {
    return {
      goals: (row?.goals ?? []) as Intake['goals'],
      goalNotes: row?.goalNotes ?? null,
      activityLevel: (row?.activityLevel as Intake['activityLevel']) ?? null,
      sleepHours: row?.sleepHours ?? null,
      stressLevel: row?.stressLevel ?? null,
      smoking: (row?.smoking as Intake['smoking']) ?? null,
      alcohol: (row?.alcohol as Intake['alcohol']) ?? null,
      mealsPerDay: row?.mealsPerDay ?? null,
      waterIntakeL: row?.waterIntakeL ?? null,
      foodPreferences: row?.foodPreferences ?? null,
      observations: row?.observations ?? null,
      customFields: row?.customFields ?? {},
      updatedAt: iso(row?.updatedAt),
    };
  }

  async getIntake(actor: Actor, clientId: string): Promise<Intake> {
    await this.clients.assertAccess(actor, clientId);
    return this.toIntake(await this.intakeRow(actor.orgId, clientId));
  }

  async saveIntake(actor: Actor, clientId: string, input: IntakeInput): Promise<Intake> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const existing = await this.intakeRow(actor.orgId, clientId);
    const set: Partial<typeof clientIntake.$inferInsert> = {
      ...pick(input, ['goals', 'goalNotes', 'activityLevel', 'sleepHours', 'stressLevel', 'smoking', 'alcohol', 'mealsPerDay', 'waterIntakeL', 'foodPreferences', 'observations'] as const),
      updatedBy: actor.userId,
    };
    if (input.customFields !== undefined) {
      set.customFields = await this.customFields.clean(actor.orgId, 'client_intake', input.customFields, existing?.customFields ?? {});
    }
    await this.db
      .tx()
      .insert(clientIntake)
      .values({ organizationId: actor.orgId, clientId, ...set })
      .onConflictDoUpdate({ target: [clientIntake.organizationId, clientIntake.clientId], set });
    return this.toIntake(await this.intakeRow(actor.orgId, clientId));
  }

  // ---------------------------------------------------------------------------
  // Condiciones
  // ---------------------------------------------------------------------------

  async listConditions(actor: Actor, clientId: string): Promise<Condition[]> {
    await this.clients.assertAccess(actor, clientId);
    const rows = await this.db
      .tx()
      .select()
      .from(clientConditions)
      .where(and(eq(clientConditions.organizationId, actor.orgId), eq(clientConditions.clientId, clientId)))
      .orderBy(desc(clientConditions.isActive), asc(clientConditions.kind), asc(clientConditions.name));
    return rows.map(toCondition);
  }

  async createCondition(actor: Actor, clientId: string, input: ConditionInput): Promise<Condition> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const [row] = await this.db
      .tx()
      .insert(clientConditions)
      .values({
        organizationId: actor.orgId,
        clientId,
        kind: input.kind,
        name: input.name,
        code: input.code ?? null,
        severity: input.severity ?? null,
        relationship: input.relationship ?? null,
        details: input.details ?? null,
        onsetDate: input.onsetDate ?? null,
        resolvedAt: input.resolvedAt ?? null,
        isActive: input.isActive ?? true,
        recordedBy: actor.userId,
      })
      .returning();
    return toCondition(row!);
  }

  async updateCondition(actor: Actor, clientId: string, id: string, input: ConditionUpdate): Promise<Condition> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const set = pick(input, CONDITION_KEYS);
    const where = and(eq(clientConditions.organizationId, actor.orgId), eq(clientConditions.clientId, clientId), eq(clientConditions.id, id));
    const [row] =
      Object.keys(set).length > 0
        ? await this.db.tx().update(clientConditions).set(set).where(where).returning()
        : await this.db.tx().select().from(clientConditions).where(where).limit(1);
    if (!row) throw ApiError.notFound('No encontramos esa condición.');
    return toCondition(row);
  }

  // ---------------------------------------------------------------------------
  // Medicamentos y suplementos
  // ---------------------------------------------------------------------------

  async listMedications(actor: Actor, clientId: string): Promise<Medication[]> {
    await this.clients.assertAccess(actor, clientId);
    const rows = await this.db
      .tx()
      .select()
      .from(clientMedications)
      .where(and(eq(clientMedications.organizationId, actor.orgId), eq(clientMedications.clientId, clientId)))
      .orderBy(desc(clientMedications.isActive), asc(clientMedications.kind), asc(clientMedications.name));
    return rows.map(toMedication);
  }

  async createMedication(actor: Actor, clientId: string, input: MedicationInput): Promise<Medication> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const [row] = await this.db
      .tx()
      .insert(clientMedications)
      .values({
        organizationId: actor.orgId,
        clientId,
        kind: input.kind,
        name: input.name,
        dose: input.dose ?? null,
        frequency: input.frequency ?? null,
        reason: input.reason ?? null,
        timingNote: input.timingNote ?? null,
        scheduledTime: input.scheduledTime ?? null,
        daysOfWeek: input.daysOfWeek ?? null,
        startedOn: input.startedOn ?? null,
        endedOn: input.endedOn ?? null,
        isActive: input.isActive ?? true,
        notes: input.notes ?? null,
        recordedBy: actor.userId,
      })
      .returning();
    await this.medicationsChanged(actor.orgId, clientId);
    return toMedication(row!);
  }

  async updateMedication(actor: Actor, clientId: string, id: string, input: MedicationUpdate): Promise<Medication> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const set: Record<string, unknown> = pick(input, MEDICATION_KEYS);
    // «Ya no lo toma» lo cierra ayer (en la zona de la organización): sale del checklist
    // desde hoy y los días pasados siguen como fueron. Reactivarlo quita esa fecha de fin.
    const localToday = sql`(SELECT (now() AT TIME ZONE o.timezone)::date FROM organizations o WHERE o.id = ${clientMedications.organizationId})`;
    if (input.isActive === false && input.endedOn === undefined) set.endedOn = sql`coalesce(${clientMedications.endedOn}, ${localToday} - 1)`;
    if (input.isActive === true && input.endedOn === undefined)
      set.endedOn = sql`CASE WHEN ${clientMedications.endedOn} <= ${localToday} THEN NULL ELSE ${clientMedications.endedOn} END`;
    const where = and(eq(clientMedications.organizationId, actor.orgId), eq(clientMedications.clientId, clientId), eq(clientMedications.id, id));
    const [row] =
      Object.keys(set).length > 0
        ? await this.db.tx().update(clientMedications).set(set).where(where).returning()
        : await this.db.tx().select().from(clientMedications).where(where).limit(1);
    if (!row) throw ApiError.notFound('No encontramos ese medicamento.');
    if (Object.keys(set).length > 0) await this.medicationsChanged(actor.orgId, clientId);
    return toMedication(row);
  }

  /** Medicamentos y suplementos activos del cliente, con o sin días (D163). Uso interno: quien llama ya verificó el acceso. */
  async activeMedications(orgId: string, clientId: string): Promise<Medication[]> {
    const rows = await this.db
      .tx()
      .select()
      .from(clientMedications)
      .where(and(eq(clientMedications.organizationId, orgId), eq(clientMedications.clientId, clientId), eq(clientMedications.isActive, true)))
      .orderBy(asc(clientMedications.scheduledTime), asc(clientMedications.name));
    return rows.map(toMedication);
  }

  /**
   * Lo que va en el checklist de un cliente entre dos fechas: los medicamentos
   * y suplementos con días que se cruzan con el rango. Uso interno (checklist y
   * recordatorios): quien llama ya verificó el acceso.
   */
  async scheduledMedications(orgId: string, clientId: string, from: string, to: string): Promise<ScheduledMedication[]> {
    const rows = await this.db
      .tx()
      .select()
      .from(clientMedications)
      .where(
        and(
          eq(clientMedications.organizationId, orgId),
          eq(clientMedications.clientId, clientId),
          isNotNull(clientMedications.daysOfWeek),
          sql`(${clientMedications.startedOn} IS NULL OR ${clientMedications.startedOn} <= ${to}::date)`,
          sql`(${clientMedications.endedOn} IS NULL OR ${clientMedications.endedOn} >= ${from}::date)`,
          sql`(${clientMedications.isActive} OR ${clientMedications.endedOn} IS NOT NULL)`,
        ),
      )
      .orderBy(asc(clientMedications.scheduledTime), asc(clientMedications.name));
    return rows.map((r) => toMedication(r) as ScheduledMedication);
  }

  /**
   * Los suplementos que traía un plan (de una plantilla o una versión vieja)
   * pasan a «Medicamentos y suplementos»: los que no estén anotados se agregan
   * y a los que ya estén sin días se les ponen (D156). Uso interno.
   */
  async adoptPlanSupplements(orgId: string, clientId: string, supplements: readonly MealPlanSupplementInput[], userId: string | null): Promise<void> {
    if (!supplements.length) return;
    const tx = this.db.tx();
    const current = await tx
      .select()
      .from(clientMedications)
      .where(and(eq(clientMedications.organizationId, orgId), eq(clientMedications.clientId, clientId), eq(clientMedications.isActive, true)));
    const byName = new Map(current.map((m) => [m.name.trim().toLowerCase(), m]));
    for (const s of supplements) {
      const key = s.name.trim().toLowerCase();
      const same = byName.get(key);
      if (same) {
        if (same.daysOfWeek == null) {
          await tx
            .update(clientMedications)
            .set({ timingNote: same.timingNote ?? s.timingNote ?? null, scheduledTime: same.scheduledTime ?? s.scheduledTime ?? null, daysOfWeek: s.daysOfWeek })
            .where(and(eq(clientMedications.organizationId, orgId), eq(clientMedications.id, same.id)));
        }
        continue;
      }
      const [row] = await tx
        .insert(clientMedications)
        .values({
          organizationId: orgId,
          clientId,
          kind: 'supplement',
          name: s.name.trim(),
          dose: s.dose ?? null,
          timingNote: s.timingNote ?? null,
          scheduledTime: s.scheduledTime ?? null,
          daysOfWeek: s.daysOfWeek,
          startedOn: sql`current_date`,
          recordedBy: userId,
        })
        .returning();
      byName.set(key, row!);
    }
    await this.medicationsChanged(orgId, clientId);
  }

  /** Arranque (D144): si cada cliente tiene objetivos y nivel de actividad. Uso interno. */
  async intakeProgress(orgId: string, clientIds: readonly string[]): Promise<Map<string, { hasGoals: boolean; hasActivity: boolean }>> {
    const out = new Map<string, { hasGoals: boolean; hasActivity: boolean }>();
    if (!clientIds.length) return out;
    const rows = await this.db
      .tx()
      .select({ clientId: clientIntake.clientId, goals: clientIntake.goals, activityLevel: clientIntake.activityLevel })
      .from(clientIntake)
      .where(and(eq(clientIntake.organizationId, orgId), inArray(clientIntake.clientId, [...clientIds])));
    for (const r of rows) out.set(r.clientId, { hasGoals: r.goals.length > 0, hasActivity: !!r.activityLevel });
    return out;
  }
}
