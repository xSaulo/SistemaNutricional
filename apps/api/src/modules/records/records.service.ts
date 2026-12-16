import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import {
  Condition,
  ConditionInput,
  ConditionUpdate,
  FOOD_ALERT_KINDS,
  Intake,
  IntakeInput,
  Medication,
  MedicationInput,
  MedicationUpdate,
} from '@sn/shared';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { DatabaseService } from '../../database/database.service';
import { clientConditions, clientIntake, clientMedications } from '../../database/schema';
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
const MEDICATION_KEYS = ['kind', 'name', 'dose', 'frequency', 'reason', 'startedOn', 'endedOn', 'isActive', 'notes'] as const;

/**
 * Expediente clínico: objetivos y hábitos, condiciones y medicamentos.
 * Antes de tocar nada verifica que el actor atiende al cliente; los cambios
 * quedan en la bitácora por los disparadores de la base. No se borra nada:
 * una condición o un medicamento que ya no aplica se marca inactivo.
 */
@Injectable()
export class RecordsService {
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
        startedOn: input.startedOn ?? null,
        endedOn: input.endedOn ?? null,
        isActive: input.isActive ?? true,
        notes: input.notes ?? null,
        recordedBy: actor.userId,
      })
      .returning();
    return toMedication(row!);
  }

  async updateMedication(actor: Actor, clientId: string, id: string, input: MedicationUpdate): Promise<Medication> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const set = pick(input, MEDICATION_KEYS);
    const where = and(eq(clientMedications.organizationId, actor.orgId), eq(clientMedications.clientId, clientId), eq(clientMedications.id, id));
    const [row] =
      Object.keys(set).length > 0
        ? await this.db.tx().update(clientMedications).set(set).where(where).returning()
        : await this.db.tx().select().from(clientMedications).where(where).limit(1);
    if (!row) throw ApiError.notFound('No encontramos ese medicamento.');
    return toMedication(row);
  }
}
