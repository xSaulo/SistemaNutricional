import { HttpStatus, Injectable } from '@nestjs/common';
import {
  addDaysIso,
  dateInZone,
  DEFAULT_ROUTINE_EXERCISE_FIELDS,
  ERROR_CODES,
  Routine,
  RoutineAssignInput,
  RoutineEditorSettings,
  RoutineEditorSettingsInput,
  RoutineExerciseField,
  RoutineAssignResult,
  RoutineContent,
  RoutineCreate,
  RoutineExercise,
  RoutineSaveAsTemplateInput,
  RoutineSession,
  RoutineStatus,
  RoutineSummary,
  TrainingClientRow,
} from '@sn/shared';
import { and, type AnyColumn, asc, desc, eq, inArray, isNotNull, ne, type SQL, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { uuidv7 } from '../../common/ids';
import { DatabaseService } from '../../database/database.service';
import { ExportRow, forExport, groupRows } from '../../database/export-rows';
import { exercises, routineEditorSettings, routineExercises, routineSessions, trainingRoutines } from '../../database/schema';
import { ClientsService } from '../clients/clients.service';
import { OrganizationsService } from '../platform/organizations.service';
import { ExercisesService } from './exercises.service';

type RoutineRow = typeof trainingRoutines.$inferSelect;

/** Lo que la adherencia necesita de una rutina publicada para saber qué días cubre. */
/** published: hay una rutina nueva vigente; false: el cliente quedó sin rutina. */
export type RoutineChangedListener = (orgId: string, clientId: string, published: boolean) => Promise<void>;

export interface PublishedRoutineSpan {
  id: string;
  name: string;
  version: number;
  /** Primer día de la rutina (si no se indicó, el día en que se publicó). */
  validFrom: string;
  validTo: string | null;
  archivedAt: Date | null;
  /** Máscara de días de cada sesión (0 = libre). */
  sessionDays: number[];
}

const CLIENT_ROUTINES_LIMIT = 100;
const TEMPLATES_LIMIT = 200;

const invalid = (fields: Record<string, string>) => new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Revisá los datos marcados.', fields);
const conflict = (message: string) => new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, message);
const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null);
const iso = (d: Date | null) => (d ? d.toISOString() : null);

function toSummary(r: RoutineRow, sessionCount: number): RoutineSummary {
  return {
    id: r.id,
    clientId: r.clientId ?? null,
    isTemplate: r.isTemplate,
    name: r.name,
    goal: r.goal ?? null,
    status: r.status as RoutineStatus,
    version: r.version,
    validFrom: r.validFrom ?? null,
    validTo: r.validTo ?? null,
    sessionCount,
    basedOnRoutineId: r.basedOnRoutineId ?? null,
    createdBy: r.createdBy ?? null,
    publishedAt: iso(r.publishedAt),
    archivedAt: iso(r.archivedAt),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** Contenido editable de una rutina ya cargada, para copiarla a otra. */
function contentOf(r: Routine, name: string): RoutineContent {
  return {
    name,
    goal: r.goal,
    validFrom: null,
    validTo: null,
    notes: r.notes,
    sessions: r.sessions.map((s) => ({
      name: s.name,
      daysOfWeek: s.daysOfWeek,
      scheduledTime: s.scheduledTime,
      focus: s.focus,
      notes: s.notes,
      exercises: s.exercises.map((e) => ({
        exerciseId: e.exerciseId,
        blockLabel: e.blockLabel,
        sets: e.sets,
        reps: e.reps,
        load: e.load,
        restSeconds: e.restSeconds,
        tempo: e.tempo,
        effort: e.effort,
        duration: e.duration,
        distance: e.distance,
        notes: e.notes,
      })),
    })),
  };
}

/**
 * Rutinas de entrenamiento de cada cliente y plantillas, con el mismo ciclo de
 * los planes alimenticios (D66): borrador que se guarda completo, publicación
 * que archiva la vigente anterior y versión nueva para corregir.
 */
@Injectable()
export class RoutinesService {
  private readonly listeners: RoutineChangedListener[] = [];

  /** Otros módulos (recordatorios) se enteran cuando cambia la rutina vigente de un cliente. */
  onActiveRoutineChanged(listener: RoutineChangedListener): void {
    this.listeners.push(listener);
  }

  private async activeChanged(orgId: string, clientId: string, published: boolean): Promise<void> {
    for (const l of this.listeners) await l(orgId, clientId, published);
  }

  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly organizations: OrganizationsService,
    private readonly exercises: ExercisesService,
  ) {}

  /** Exportación (módulo privacy): las rutinas del cliente y sus versiones, con sesiones y ejercicios. */
  async exportData(orgId: string, clientId: string): Promise<ExportRow[]> {
    const tx = this.db.tx();
    const routines = forExport(
      await tx
        .select()
        .from(trainingRoutines)
        .where(and(eq(trainingRoutines.organizationId, orgId), eq(trainingRoutines.clientId, clientId)))
        .orderBy(asc(trainingRoutines.createdAt)),
    );
    const routineIds = routines.map((r) => r.id as string);
    if (!routineIds.length) return [];
    const sessions = forExport(
      await tx
        .select()
        .from(routineSessions)
        .where(and(eq(routineSessions.organizationId, orgId), inArray(routineSessions.routineId, routineIds)))
        .orderBy(asc(routineSessions.sortOrder)),
    );
    const sessionIds = sessions.map((x) => x.id as string);
    const items = sessionIds.length
      ? forExport(
          await tx
            .select({ item: routineExercises, exerciseName: exercises.name })
            .from(routineExercises)
            .innerJoin(exercises, eq(exercises.id, routineExercises.exerciseId))
            .where(and(eq(routineExercises.organizationId, orgId), inArray(routineExercises.sessionId, sessionIds)))
            .orderBy(asc(routineExercises.sortOrder))
            .then((rows) => rows.map((r) => ({ ...r.item, exerciseName: r.exerciseName }))),
        )
      : [];
    const itemsBy = groupRows(items, 'sessionId');
    const sessionsBy = groupRows(
      sessions.map((x) => ({ ...x, exercises: itemsBy.get(x.id as string) ?? [] })),
      'routineId',
    );
    return routines.map((r) => ({ ...r, sessions: sessionsBy.get(r.id as string) ?? [] }));
  }

  // ---------------------------------------------------------------------------
  // Campos del editor (D162)
  // ---------------------------------------------------------------------------

  /** Campos de los ejercicios que esta persona ve en el editor. Sin fila, los de siempre. */
  async editorSettings(actor: Actor): Promise<RoutineEditorSettings> {
    const membershipId = this.ownMembership(actor);
    const [row] = await this.db
      .tx()
      .select({ fields: routineEditorSettings.exerciseFields })
      .from(routineEditorSettings)
      .where(and(eq(routineEditorSettings.organizationId, actor.orgId), eq(routineEditorSettings.membershipId, membershipId)))
      .limit(1);
    if (!row) return { exerciseFields: [...DEFAULT_ROUTINE_EXERCISE_FIELDS], isDefault: true };
    return { exerciseFields: row.fields as RoutineExerciseField[], isDefault: false };
  }

  /** Cada quien elige los suyos; no toca lo que ya tienen guardado las rutinas. */
  async setEditorSettings(actor: Actor, input: RoutineEditorSettingsInput): Promise<RoutineEditorSettings> {
    const membershipId = this.ownMembership(actor);
    await this.db
      .tx()
      .insert(routineEditorSettings)
      .values({ organizationId: actor.orgId, membershipId, exerciseFields: input.exerciseFields })
      .onConflictDoUpdate({
        target: [routineEditorSettings.organizationId, routineEditorSettings.membershipId],
        set: { exerciseFields: input.exerciseFields, updatedAt: new Date() },
      });
    return { exerciseFields: input.exerciseFields, isDefault: false };
  }

  private ownMembership(actor: Actor): string {
    if (!actor.membershipId) throw new ApiError(HttpStatus.FORBIDDEN, ERROR_CODES.FORBIDDEN, 'Solo el equipo configura el editor de rutinas.');
    return actor.membershipId;
  }

  async timeZone(orgId: string): Promise<string> {
    const org = await this.organizations.getAccessInfo(orgId);
    return org?.timezone ?? 'America/Costa_Rica';
  }

  // ---------------------------------------------------------------------------
  // Lectura
  // ---------------------------------------------------------------------------

  private async row(orgId: string, id: string): Promise<RoutineRow | null> {
    const [row] = await this.db
      .tx()
      .select()
      .from(trainingRoutines)
      .where(and(eq(trainingRoutines.organizationId, orgId), eq(trainingRoutines.id, id)))
      .limit(1);
    return row ?? null;
  }

  private async clientRow(actor: Actor, clientId: string, id: string, opts: { writable?: boolean } = {}): Promise<RoutineRow> {
    await this.clients.assertAccess(actor, clientId, opts);
    const row = await this.row(actor.orgId, id);
    if (!row || row.clientId !== clientId) throw ApiError.notFound('No encontramos esa rutina.');
    return row;
  }

  private async templateRow(actor: Actor, id: string): Promise<RoutineRow> {
    const row = await this.row(actor.orgId, id);
    if (!row || !row.isTemplate) throw ApiError.notFound('No encontramos esa plantilla.');
    return row;
  }

  /** Sesiones por rutina, para los resúmenes de una lista (una consulta). */
  private async sessionCounts(orgId: string, ids: readonly string[]): Promise<Map<string, number>> {
    if (!ids.length) return new Map();
    const rows = await this.db
      .tx()
      .select({ routineId: routineSessions.routineId, n: sql<number>`count(*)::int` })
      .from(routineSessions)
      .where(and(eq(routineSessions.organizationId, orgId), inArray(routineSessions.routineId, [...ids])))
      .groupBy(routineSessions.routineId);
    return new Map(rows.map((r) => [r.routineId, r.n]));
  }

  private async summaries(orgId: string, rows: readonly RoutineRow[]): Promise<RoutineSummary[]> {
    const counts = await this.sessionCounts(
      orgId,
      rows.map((r) => r.id),
    );
    return rows.map((r) => toSummary(r, counts.get(r.id) ?? 0));
  }

  /** Rutina completa en tres consultas, sin importar cuántas sesiones tenga. */
  async load(orgId: string, row: RoutineRow): Promise<Routine> {
    const tx = this.db.tx();
    const sessions = await tx
      .select()
      .from(routineSessions)
      .where(and(eq(routineSessions.organizationId, orgId), eq(routineSessions.routineId, row.id)))
      .orderBy(asc(routineSessions.sortOrder));
    const sessionIds = sessions.map((s) => s.id);
    const lines = sessionIds.length
      ? await tx
          .select()
          .from(routineExercises)
          .where(and(eq(routineExercises.organizationId, orgId), inArray(routineExercises.sessionId, sessionIds)))
          .orderBy(asc(routineExercises.sessionId), asc(routineExercises.sortOrder))
      : [];
    const info = await this.exercises.forRoutines(
      orgId,
      lines.map((l) => l.exerciseId),
    );
    const bySession = new Map<string, RoutineExercise[]>();
    for (const l of lines) {
      const list = bySession.get(l.sessionId) ?? [];
      const e = info.get(l.exerciseId);
      list.push({
        id: l.id,
        exerciseId: l.exerciseId,
        exerciseName: e?.name ?? 'Ejercicio no disponible',
        primaryMuscle: e?.primaryMuscle ?? null,
        blockLabel: l.blockLabel ?? null,
        sets: l.sets ?? null,
        reps: l.reps ?? null,
        load: l.load ?? null,
        restSeconds: l.restSeconds ?? null,
        tempo: l.tempo ?? null,
        effort: l.effort ?? null,
        duration: l.duration ?? null,
        distance: l.distance ?? null,
        notes: l.notes ?? null,
      });
      bySession.set(l.sessionId, list);
    }
    const routineSessionsDto: RoutineSession[] = sessions.map((s) => ({
      id: s.id,
      name: s.name,
      daysOfWeek: s.daysOfWeek,
      scheduledTime: hhmm(s.scheduledTime),
      focus: s.focus ?? null,
      notes: s.notes ?? null,
      exercises: bySession.get(s.id) ?? [],
    }));
    return { ...toSummary(row, sessions.length), notes: row.notes ?? null, sessions: routineSessionsDto };
  }

  async listForClient(actor: Actor, clientId: string): Promise<RoutineSummary[]> {
    await this.clients.assertAccess(actor, clientId);
    const rows = await this.db
      .tx()
      .select()
      .from(trainingRoutines)
      .where(and(eq(trainingRoutines.organizationId, actor.orgId), eq(trainingRoutines.clientId, clientId)))
      .orderBy(desc(trainingRoutines.createdAt))
      .limit(CLIENT_ROUTINES_LIMIT);
    return this.summaries(actor.orgId, rows);
  }

  async getForClient(actor: Actor, clientId: string, id: string): Promise<Routine> {
    return this.load(actor.orgId, await this.clientRow(actor, clientId, id));
  }

  async listTemplates(actor: Actor, archived: boolean): Promise<RoutineSummary[]> {
    const rows = await this.db
      .tx()
      .select()
      .from(trainingRoutines)
      .where(
        and(
          eq(trainingRoutines.organizationId, actor.orgId),
          eq(trainingRoutines.isTemplate, true),
          archived ? eq(trainingRoutines.status, 'archived') : ne(trainingRoutines.status, 'archived'),
        ),
      )
      .orderBy(asc(trainingRoutines.name))
      .limit(TEMPLATES_LIMIT);
    return this.summaries(actor.orgId, rows);
  }

  async getTemplate(actor: Actor, id: string): Promise<Routine> {
    return this.load(actor.orgId, await this.templateRow(actor, id));
  }

  // ---------------------------------------------------------------------------
  // Guardar el contenido
  // ---------------------------------------------------------------------------

  /** Reemplaza sesiones y ejercicios de un borrador o una plantilla, en un lote por tabla. */
  private async writeContent(orgId: string, routineId: string, content: RoutineContent): Promise<void> {
    const tx = this.db.tx();
    const info = await this.exercises.forRoutines(
      orgId,
      content.sessions.flatMap((s) => s.exercises.map((e) => e.exerciseId)),
    );
    const fields: Record<string, string> = {};
    const sessions: (typeof routineSessions.$inferInsert)[] = [];
    const lines: (typeof routineExercises.$inferInsert)[] = [];
    content.sessions.forEach((s, si) => {
      const sessionId = uuidv7();
      sessions.push({
        organizationId: orgId,
        id: sessionId,
        routineId,
        name: s.name,
        daysOfWeek: s.daysOfWeek,
        scheduledTime: s.scheduledTime ?? null,
        focus: s.focus ?? null,
        notes: s.notes ?? null,
        sortOrder: si,
      });
      s.exercises.forEach((e, ei) => {
        if (!info.has(e.exerciseId)) {
          fields[`sessions.${si}.exercises.${ei}.exerciseId`] = 'Ese ejercicio no existe.';
          return;
        }
        lines.push({
          organizationId: orgId,
          id: uuidv7(),
          sessionId,
          exerciseId: e.exerciseId,
          sortOrder: ei,
          blockLabel: e.blockLabel ?? null,
          sets: e.sets ?? null,
          reps: e.reps ?? null,
          load: e.load ?? null,
          restSeconds: e.restSeconds ?? null,
          tempo: e.tempo ?? null,
          effort: e.effort ?? null,
          duration: e.duration ?? null,
          distance: e.distance ?? null,
          notes: e.notes ?? null,
        });
      });
    });
    if (Object.keys(fields).length) throw invalid(fields);
    // Los ejercicios caen en cascada con sus sesiones.
    await tx.delete(routineSessions).where(and(eq(routineSessions.organizationId, orgId), eq(routineSessions.routineId, routineId)));
    if (sessions.length) await tx.insert(routineSessions).values(sessions);
    if (lines.length) await tx.insert(routineExercises).values(lines);
  }

  private header(content: RoutineContent) {
    return {
      name: content.name,
      goal: content.goal ?? null,
      validFrom: content.validFrom ?? null,
      validTo: content.validTo ?? null,
      notes: content.notes ?? null,
    };
  }

  /** Rutina de la que se copia: una plantilla o una rutina de un cliente que el actor atiende. */
  private async source(actor: Actor, fromId: string, clientId: string | null): Promise<Routine> {
    const row = await this.row(actor.orgId, fromId);
    if (!row) throw invalid({ fromId: 'No encontramos la rutina o la plantilla de origen.' });
    if (row.clientId) {
      if (clientId && row.clientId !== clientId) throw invalid({ fromId: 'Esa rutina es de otro cliente. Usá una plantilla.' });
      await this.clients.assertAccess(actor, row.clientId);
    }
    return this.load(actor.orgId, row);
  }

  async createForClient(actor: Actor, clientId: string, input: RoutineCreate): Promise<Routine> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const from = input.fromId ? await this.source(actor, input.fromId, clientId) : null;
    const [{ next } = { next: 1 }] = await this.db
      .tx()
      .select({ next: sql<number>`coalesce(max(${trainingRoutines.version}), 0)::int + 1` })
      .from(trainingRoutines)
      .where(and(eq(trainingRoutines.organizationId, actor.orgId), eq(trainingRoutines.clientId, clientId)));
    const name = input.name ?? from?.name ?? 'Rutina de entrenamiento';
    const content = from ? contentOf(from, name) : null;
    const [row] = await this.db
      .tx()
      .insert(trainingRoutines)
      .values({
        organizationId: actor.orgId,
        clientId,
        isTemplate: false,
        status: 'draft',
        version: next,
        basedOnRoutineId: from?.id ?? null,
        createdBy: actor.userId,
        ...(content ? this.header(content) : { name }),
      })
      .returning();
    if (content) await this.writeContent(actor.orgId, row!.id, content);
    return this.load(actor.orgId, row!);
  }

  async saveForClient(actor: Actor, clientId: string, id: string, content: RoutineContent): Promise<Routine> {
    const row = await this.clientRow(actor, clientId, id, { writable: true });
    if (row.status !== 'draft') throw conflict('Esta rutina ya se publicó y no se cambia. Creá una versión nueva para corregirla.');
    await this.writeContent(actor.orgId, id, content);
    const [updated] = await this.db
      .tx()
      .update(trainingRoutines)
      .set(this.header(content))
      .where(and(eq(trainingRoutines.organizationId, actor.orgId), eq(trainingRoutines.id, id)))
      .returning();
    return this.load(actor.orgId, updated!);
  }

  /** Publica el borrador: queda vigente y la rutina vigente anterior pasa al historial. */
  async publish(actor: Actor, clientId: string, id: string): Promise<Routine> {
    const row = await this.clientRow(actor, clientId, id, { writable: true });
    if (row.status !== 'draft')
      throw conflict(row.status === 'active' ? 'Esta rutina ya está vigente.' : 'Una rutina archivada no se publica. Creá una versión nueva.');
    const [hasSession] = await this.db
      .tx()
      .select({ id: routineSessions.id })
      .from(routineSessions)
      .where(and(eq(routineSessions.organizationId, actor.orgId), eq(routineSessions.routineId, id)))
      .limit(1);
    if (!hasSession) throw invalid({ sessions: 'Agregá al menos una sesión antes de publicar.' });

    const today = dateInZone(await this.timeZone(actor.orgId));
    const yesterday = addDaysIso(today, -1);
    // La anterior termina ayer (o el día en que empezó). Va primero por el índice único de rutina vigente.
    await this.db
      .tx()
      .update(trainingRoutines)
      .set({
        status: 'archived',
        archivedAt: sql`now()`,
        validTo: sql`CASE WHEN ${trainingRoutines.validTo} IS NULL OR ${trainingRoutines.validTo} > ${yesterday}::date
                          THEN greatest(coalesce(${trainingRoutines.validFrom}, ${yesterday}::date), ${yesterday}::date)
                          ELSE ${trainingRoutines.validTo} END`,
      })
      .where(and(eq(trainingRoutines.organizationId, actor.orgId), eq(trainingRoutines.clientId, clientId), eq(trainingRoutines.status, 'active')));
    const [updated] = await this.db
      .tx()
      .update(trainingRoutines)
      .set({ status: 'active', publishedAt: sql`now()`, validFrom: row.validFrom ?? today })
      .where(and(eq(trainingRoutines.organizationId, actor.orgId), eq(trainingRoutines.id, id)))
      .returning();
    await this.activeChanged(actor.orgId, clientId, true);
    return this.load(actor.orgId, updated!);
  }

  /** Archiva una rutina vigente (el cliente queda sin rutina) o descarta un borrador. */
  async archiveForClient(actor: Actor, clientId: string, id: string): Promise<Routine> {
    const row = await this.clientRow(actor, clientId, id, { writable: true });
    if (row.status === 'archived') return this.load(actor.orgId, row);
    const [updated] = await this.db
      .tx()
      .update(trainingRoutines)
      .set({ status: 'archived', archivedAt: sql`now()` })
      .where(and(eq(trainingRoutines.organizationId, actor.orgId), eq(trainingRoutines.id, id)))
      .returning();
    if (row.status === 'active') await this.activeChanged(actor.orgId, clientId, false);
    return this.load(actor.orgId, updated!);
  }

  // ---------------------------------------------------------------------------
  // Plantillas
  // ---------------------------------------------------------------------------

  async createTemplate(actor: Actor, input: { name?: string | null; fromId?: string | null }): Promise<Routine> {
    const from = input.fromId ? await this.source(actor, input.fromId, null) : null;
    const name = input.name ?? from?.name ?? 'Plantilla de rutina';
    const content = from ? contentOf(from, name) : null;
    const [row] = await this.db
      .tx()
      .insert(trainingRoutines)
      .values({
        organizationId: actor.orgId,
        clientId: null,
        isTemplate: true,
        status: 'draft',
        basedOnRoutineId: from?.id ?? null,
        createdBy: actor.userId,
        ...(content ? this.header(content) : { name }),
      })
      .returning();
    if (content) await this.writeContent(actor.orgId, row!.id, content);
    return this.load(actor.orgId, row!);
  }

  async saveAsTemplate(actor: Actor, clientId: string, id: string, input: RoutineSaveAsTemplateInput): Promise<Routine> {
    await this.clientRow(actor, clientId, id);
    return this.createTemplate(actor, { name: input.name, fromId: id });
  }

  async saveTemplate(actor: Actor, id: string, content: RoutineContent): Promise<Routine> {
    const row = await this.templateRow(actor, id);
    if (row.status === 'archived') throw conflict('La plantilla está archivada. Restaurala para editarla.');
    await this.writeContent(actor.orgId, id, content);
    const [updated] = await this.db
      .tx()
      .update(trainingRoutines)
      .set({ ...this.header(content), validFrom: null, validTo: null })
      .where(and(eq(trainingRoutines.organizationId, actor.orgId), eq(trainingRoutines.id, id)))
      .returning();
    return this.load(actor.orgId, updated!);
  }

  async setTemplateArchived(actor: Actor, id: string, archived: boolean): Promise<Routine> {
    await this.templateRow(actor, id);
    const [updated] = await this.db
      .tx()
      .update(trainingRoutines)
      .set(archived ? { status: 'archived', archivedAt: sql`now()` } : { status: 'draft', archivedAt: null })
      .where(and(eq(trainingRoutines.organizationId, actor.orgId), eq(trainingRoutines.id, id), eq(trainingRoutines.isTemplate, true)))
      .returning();
    return this.load(actor.orgId, updated!);
  }

  // ---------------------------------------------------------------------------
  // Para el registro de lo hecho y la adherencia (uso interno: quien llama ya verificó el acceso)
  // ---------------------------------------------------------------------------

  /**
   * Rutinas publicadas del cliente que pudieron estar vigentes entre from y
   * to, de la más reciente a la más vieja, con la máscara de días de cada
   * sesión (dos consultas).
   */
  async publishedBetween(orgId: string, clientId: string, from: string, to: string): Promise<PublishedRoutineSpan[]> {
    const rows = await this.db
      .tx()
      .select({
        id: trainingRoutines.id,
        name: trainingRoutines.name,
        version: trainingRoutines.version,
        validFrom: trainingRoutines.validFrom,
        validTo: trainingRoutines.validTo,
        publishedAt: trainingRoutines.publishedAt,
        archivedAt: trainingRoutines.archivedAt,
      })
      .from(trainingRoutines)
      .where(
        and(
          eq(trainingRoutines.organizationId, orgId),
          eq(trainingRoutines.clientId, clientId),
          isNotNull(trainingRoutines.publishedAt),
          sql`coalesce(${trainingRoutines.validFrom}, ${trainingRoutines.publishedAt}::date) <= ${to}::date`,
          sql`(${trainingRoutines.validTo} IS NULL OR ${trainingRoutines.validTo} >= ${from}::date)`,
          sql`(${trainingRoutines.archivedAt} IS NULL OR ${trainingRoutines.archivedAt} >= ${from}::date - 1)`,
        ),
      )
      .orderBy(desc(trainingRoutines.publishedAt))
      .limit(CLIENT_ROUTINES_LIMIT);
    const days = new Map<string, number[]>(rows.map((r) => [r.id, []]));
    if (rows.length) {
      const sessions = await this.db
        .tx()
        .select({ routineId: routineSessions.routineId, days: routineSessions.daysOfWeek })
        .from(routineSessions)
        .where(
          and(
            eq(routineSessions.organizationId, orgId),
            inArray(
              routineSessions.routineId,
              rows.map((r) => r.id),
            ),
          ),
        );
      for (const s of sessions) days.get(s.routineId)?.push(s.days);
    }
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      version: r.version,
      validFrom: r.validFrom ?? r.publishedAt!.toISOString().slice(0, 10),
      validTo: r.validTo ?? null,
      archivedAt: r.archivedAt ?? null,
      sessionDays: days.get(r.id) ?? [],
    }));
  }

  /** Una rutina publicada del cliente, completa. */
  /** Rutina vigente del cliente, si tiene. Uso interno: quien llama ya verificó el acceso. */
  async activeFor(orgId: string, clientId: string): Promise<Routine | null> {
    const [row] = await this.db
      .tx()
      .select()
      .from(trainingRoutines)
      .where(and(eq(trainingRoutines.organizationId, orgId), eq(trainingRoutines.clientId, clientId), eq(trainingRoutines.status, 'active')))
      .limit(1);
    return row ? this.load(orgId, row) : null;
  }

  async loadPublished(orgId: string, clientId: string, routineId: string): Promise<Routine | null> {
    const [row] = await this.db
      .tx()
      .select()
      .from(trainingRoutines)
      .where(
        and(
          eq(trainingRoutines.organizationId, orgId),
          eq(trainingRoutines.clientId, clientId),
          eq(trainingRoutines.id, routineId),
          isNotNull(trainingRoutines.publishedAt),
        ),
      )
      .limit(1);
    return row ? this.load(orgId, row) : null;
  }

  /** Condición para listas de clientes (D158): la fila tiene una rutina vigente. Recibe la columna del id del cliente. */
  hasActiveCondition(orgId: string, clientIdColumn: AnyColumn): SQL {
    return sql`EXISTS (SELECT 1 FROM training_routines tr
                        WHERE tr.organization_id = ${orgId} AND tr.client_id = ${clientIdColumn} AND tr.status = 'active')`;
  }

  /** Rutina vigente y borrador más reciente de cada cliente (D158). Uso interno: quien llama ya verificó el acceso. */
  async currentByClient(orgId: string, clientIds: readonly string[]): Promise<Map<string, Pick<TrainingClientRow, 'active' | 'draft'>>> {
    const out = new Map<string, Pick<TrainingClientRow, 'active' | 'draft'>>();
    if (!clientIds.length) return out;
    const rows = await this.db
      .tx()
      .select({
        id: trainingRoutines.id,
        clientId: trainingRoutines.clientId,
        name: trainingRoutines.name,
        status: trainingRoutines.status,
        validFrom: trainingRoutines.validFrom,
        validTo: trainingRoutines.validTo,
      })
      .from(trainingRoutines)
      .where(
        and(eq(trainingRoutines.organizationId, orgId), inArray(trainingRoutines.clientId, [...clientIds]), inArray(trainingRoutines.status, ['draft', 'active'])),
      )
      .orderBy(desc(trainingRoutines.createdAt));
    for (const r of rows) {
      const entry = out.get(r.clientId!) ?? { active: null, draft: null };
      if (r.status === 'active') entry.active = { id: r.id, name: r.name, validFrom: r.validFrom ?? null, validTo: r.validTo ?? null };
      else entry.draft ??= { id: r.id, name: r.name };
      out.set(r.clientId!, entry);
    }
    return out;
  }

  /**
   * Asignar (D158): copia la plantilla a cada cliente y la publica. Todo va en
   * la transacción de la petición: si un cliente falla, no se asigna a ninguno.
   */
  async assign(actor: Actor, input: RoutineAssignInput): Promise<RoutineAssignResult> {
    const template = await this.templateRow(actor, input.templateId);
    if (template.status === 'archived') throw conflict('La plantilla está archivada. Restaurala para asignarla.');
    if (!(await this.sessionCounts(actor.orgId, [template.id])).get(template.id)) {
      throw invalid({ templateId: 'Esa plantilla no tiene sesiones. Agregale al menos una antes de asignarla.' });
    }
    // Siempre en el mismo orden, para que dos asignaciones a la vez no se bloqueen entre sí.
    for (const clientId of [...input.clientIds].sort()) {
      const draft = await this.createForClient(actor, clientId, { fromId: template.id });
      await this.publish(actor, clientId, draft.id);
    }
    return { assigned: input.clientIds.length };
  }

  /**
   * Arranque (D144): si cada cliente tiene una rutina vigente o al menos un
   * borrador. Uso interno: quien llama ya verificó el acceso.
   */
  async routineStateByClient(orgId: string, clientIds: readonly string[]): Promise<Map<string, 'draft' | 'active'>> {
    const out = new Map<string, 'draft' | 'active'>();
    if (!clientIds.length) return out;
    const rows = await this.db
      .tx()
      .selectDistinct({ clientId: trainingRoutines.clientId, status: trainingRoutines.status })
      .from(trainingRoutines)
      .where(
        and(eq(trainingRoutines.organizationId, orgId), inArray(trainingRoutines.clientId, [...clientIds]), inArray(trainingRoutines.status, ['draft', 'active'])),
      );
    for (const r of rows) if (r.clientId && (r.status === 'active' || !out.has(r.clientId))) out.set(r.clientId, r.status as 'draft' | 'active');
    return out;
  }
}
