import { HttpStatus, Injectable } from '@nestjs/common';
import {
  type WorkoutWeek,
  type WorkoutWeekQuery,
  WORKOUT_WEEK_MAX_DAYS,
  addDaysIso,
  CHECKLIST_BACKFILL_DAYS,
  coveringSpan,
  dateInZone,
  daysBetween,
  ERROR_CODES,
  hasWeekday,
  Page,
  Routine,
  TrainingClientRow,
  TrainingClientsQuery,
  weekdayMondayZero,
  WorkoutDay,
  WorkoutHistoryQuery,
  WorkoutLog,
  WorkoutLogDelete,
  WorkoutLogInput,
  type WorkoutSet,
  type WorkoutStatus,
} from '@sn/shared';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { uuidv7 } from '../../common/ids';
import { DatabaseService } from '../../database/database.service';
import { ExportRow, forExport, groupRows } from '../../database/export-rows';
import { exercises, routineExercises, routineSessions, workoutLogExercises, workoutLogs } from '../../database/schema';
import { ClientsService } from '../clients/clients.service';
import { ExercisesService } from './exercises.service';
import { type PublishedRoutineSpan, RoutinesService } from './routines.service';

type LogRow = typeof workoutLogs.$inferSelect;

/** Lo que cuenta para la adherencia en un día. */
export interface WorkoutDayCounts {
  routineId: string | null;
  workoutsPlanned: number;
  workoutsDone: number;
}

/** Se avisa después de guardar o borrar un registro (la adherencia recalcula ese día). */
export type WorkoutChangedListener = (orgId: string, clientId: string, date: string) => Promise<void>;

interface DayRoutine {
  date: string;
  today: string;
  span: PublishedRoutineSpan | null;
  routine: Routine | null;
  nextRoutineFrom: string | null;
}

const invalid = (fields: Record<string, string>) => new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Revisá los datos marcados.', fields);
const conflict = (message: string) => new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, message);

/** Registro que cuenta como hecho para la adherencia. */
const counts = (status: string) => status === 'completed' || status === 'partial';

function encodeCursor(r: Pick<LogRow, 'performedOn' | 'id'>): string {
  return Buffer.from(JSON.stringify([r.performedOn, r.id])).toString('base64url');
}

function decodeCursor(cursor: string): [string, string] | null {
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && v.length === 2 && /^\d{4}-\d{2}-\d{2}$/.test(v[0]) && /^[0-9a-f-]{36}$/i.test(v[1])) return v as [string, string];
  } catch {
    // cursor dañado
  }
  return null;
}

/**
 * Registro de las sesiones que hace el cliente (D67): hoy y hasta dos días
 * atrás, un registro por sesión por día, con el checklist de ejercicios y sus
 * series. El profesional lo ve sin editarlo.
 */
@Injectable()
export class WorkoutsService {
  private readonly listeners: WorkoutChangedListener[] = [];

  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly routines: RoutinesService,
    private readonly exercises: ExercisesService,
  ) {}

  /** La adherencia se suscribe aquí para no depender en ciclo del módulo de entrenamiento (D68). */
  onWorkoutChanged(listener: WorkoutChangedListener): void {
    this.listeners.push(listener);
  }

  private clientOf(actor: Actor): string {
    if (actor.kind !== 'client' || !actor.clientId) throw ApiError.forbidden();
    return actor.clientId;
  }

  // ---------------------------------------------------------------------------
  // Día
  // ---------------------------------------------------------------------------

  private async dayRoutine(orgId: string, clientId: string, date?: string): Promise<DayRoutine> {
    const timeZone = await this.routines.timeZone(orgId);
    const today = dateInZone(timeZone);
    const day = date ?? today;
    const spans = await this.routines.publishedBetween(orgId, clientId, day, addDaysIso(day, 366));
    const span = coveringSpan(spans, day, timeZone);
    const routine = span ? await this.routines.loadPublished(orgId, clientId, span.id) : null;
    const next = span
      ? null
      : (spans
          .filter((s) => s.validFrom > day && !s.archivedAt)
          .map((s) => s.validFrom)
          .sort()[0] ?? null);
    return { date: day, today, span: routine ? span : null, routine, nextRoutineFrom: next };
  }

  /** ¿El cliente ya registró esa sesión ese día (hecha o no)? Uso interno, para los recordatorios. */
  /** Exportación (módulo privacy): cada entrenamiento registrado con lo que se hizo de cada ejercicio. */
  async exportData(orgId: string, clientId: string): Promise<ExportRow[]> {
    const tx = this.db.tx();
    const logs = forExport(
      await tx
        .select()
        .from(workoutLogs)
        .where(and(eq(workoutLogs.organizationId, orgId), eq(workoutLogs.clientId, clientId)))
        .orderBy(asc(workoutLogs.performedOn)),
    );
    const logIds = logs.map((l) => l.id as string);
    if (!logIds.length) return [];
    const done = forExport(
      await tx
        .select({ done: workoutLogExercises, exerciseName: exercises.name })
        .from(workoutLogExercises)
        .innerJoin(routineExercises, and(eq(routineExercises.organizationId, workoutLogExercises.organizationId), eq(routineExercises.id, workoutLogExercises.routineExerciseId)))
        .innerJoin(exercises, eq(exercises.id, routineExercises.exerciseId))
        .where(and(eq(workoutLogExercises.organizationId, orgId), inArray(workoutLogExercises.workoutLogId, logIds)))
        .then((rows) => rows.map((r) => ({ ...r.done, exerciseName: r.exerciseName }))),
    );
    const doneBy = groupRows(done, 'workoutLogId');
    return logs.map((l) => ({ ...l, exercises: doneBy.get(l.id as string) ?? [] }));
  }

  async isLogged(orgId: string, clientId: string, sessionId: string, date: string): Promise<boolean> {
    const [row] = await this.db
      .tx()
      .select({ id: workoutLogs.id })
      .from(workoutLogs)
      .where(
        and(
          eq(workoutLogs.organizationId, orgId),
          eq(workoutLogs.clientId, clientId),
          eq(workoutLogs.performedOn, date),
          eq(workoutLogs.sessionId, sessionId),
        ),
      )
      .limit(1);
    return !!row;
  }

  private async logsOn(orgId: string, clientId: string, date: string): Promise<LogRow[]> {
    return this.db
      .tx()
      .select()
      .from(workoutLogs)
      .where(and(eq(workoutLogs.organizationId, orgId), eq(workoutLogs.clientId, clientId), eq(workoutLogs.performedOn, date)));
  }

  /** Los registros con sus ejercicios y nombres, en dos consultas. */
  private async toLogs(orgId: string, rows: readonly LogRow[]): Promise<WorkoutLog[]> {
    if (!rows.length) return [];
    const tx = this.db.tx();
    const sessionNames = new Map(
      (
        await tx
          .select({ id: routineSessions.id, name: routineSessions.name })
          .from(routineSessions)
          .where(
            and(
              eq(routineSessions.organizationId, orgId),
              inArray(
                routineSessions.id,
                rows.map((r) => r.sessionId),
              ),
            ),
          )
      ).map((s) => [s.id, s.name]),
    );
    const lines = await tx
      .select({ line: workoutLogExercises, name: exercises.name, sortOrder: routineExercises.sortOrder })
      .from(workoutLogExercises)
      .innerJoin(
        routineExercises,
        and(eq(routineExercises.organizationId, workoutLogExercises.organizationId), eq(routineExercises.id, workoutLogExercises.routineExerciseId)),
      )
      .leftJoin(exercises, eq(exercises.id, routineExercises.exerciseId))
      .where(
        and(
          eq(workoutLogExercises.organizationId, orgId),
          inArray(
            workoutLogExercises.workoutLogId,
            rows.map((r) => r.id),
          ),
        ),
      )
      .orderBy(asc(workoutLogExercises.workoutLogId), asc(routineExercises.sortOrder));
    const byLog = new Map<string, WorkoutLog['exercises']>();
    for (const { line, name } of lines) {
      const list = byLog.get(line.workoutLogId) ?? [];
      list.push({
        routineExerciseId: line.routineExerciseId,
        exerciseName: name ?? 'Ejercicio no disponible',
        completed: line.completed,
        sets: line.setsDone,
        note: line.note ?? null,
      });
      byLog.set(line.workoutLogId, list);
    }
    return rows.map((r) => ({
      id: r.id,
      routineId: r.routineId,
      sessionId: r.sessionId,
      sessionName: sessionNames.get(r.sessionId) ?? 'Sesión',
      performedOn: r.performedOn,
      status: r.status as WorkoutStatus,
      perceivedEffort: r.perceivedEffort ?? null,
      rating: r.rating ?? null,
      durationMin: r.durationMin ?? null,
      comment: r.comment ?? null,
      exercises: byLog.get(r.id) ?? [],
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  private async assemble(orgId: string, clientId: string, d: DayRoutine, forClient: boolean): Promise<WorkoutDay> {
    const logs = await this.toLogs(orgId, await this.logsOn(orgId, clientId, d.date));
    const bySession = new Map(logs.map((l) => [l.sessionId, l]));
    const wd = weekdayMondayZero(d.date);
    const exerciseIds = (d.routine?.sessions ?? []).flatMap((s) => s.exercises.map((e) => e.exerciseId));
    const media = await this.exercises.mediaOf(orgId, exerciseIds);
    const info = await this.exercises.forRoutines(orgId, exerciseIds);
    const back = daysBetween(d.date, d.today);
    return {
      date: d.date,
      today: d.today,
      editable: forClient && back >= 0 && back <= CHECKLIST_BACKFILL_DAYS,
      routine: d.routine ? { id: d.routine.id, name: d.routine.name, goal: d.routine.goal, version: d.routine.version, notes: d.routine.notes } : null,
      nextRoutineFrom: d.nextRoutineFrom,
      sessions: (d.routine?.sessions ?? []).map((s) => ({
        session: s,
        planned: hasWeekday(s.daysOfWeek, wd),
        log: bySession.get(s.id) ?? null,
      })),
      media: Object.fromEntries([...new Set(exerciseIds)].map((id) => [id, media.get(id) ?? []])),
      instructions: Object.fromEntries([...new Set(exerciseIds)].map((id) => [id, info.get(id)?.instructions ?? null])),
    };
  }

  async dayForClient(actor: Actor, date?: string): Promise<WorkoutDay> {
    const clientId = this.clientOf(actor);
    return this.assemble(actor.orgId, clientId, await this.dayRoutine(actor.orgId, clientId, date), true);
  }

  /** Semana del portal (D164): lo registrado cada día entre dos fechas (a lo sumo dos semanas). */
  async weekForClient(actor: Actor, query: WorkoutWeekQuery): Promise<WorkoutWeek> {
    const clientId = this.clientOf(actor);
    if (daysBetween(query.from, query.to) + 1 > WORKOUT_WEEK_MAX_DAYS) throw invalid({ from: `Pedí como máximo ${WORKOUT_WEEK_MAX_DAYS} días.` });
    const today = dateInZone(await this.routines.timeZone(actor.orgId));
    // El nombre de la sesión deja reconocer lo registrado en una versión anterior de la rutina.
    const rows = await this.db
      .tx()
      .select({ date: workoutLogs.performedOn, sessionId: workoutLogs.sessionId, sessionName: routineSessions.name, status: workoutLogs.status })
      .from(workoutLogs)
      .innerJoin(routineSessions, and(eq(routineSessions.organizationId, workoutLogs.organizationId), eq(routineSessions.id, workoutLogs.sessionId)))
      .where(
        and(
          eq(workoutLogs.organizationId, actor.orgId),
          eq(workoutLogs.clientId, clientId),
          sql`${workoutLogs.performedOn} BETWEEN ${query.from}::date AND ${query.to}::date`,
        ),
      )
      .orderBy(asc(workoutLogs.performedOn));
    return { from: query.from, to: query.to, today, logs: rows };
  }

  async dayForMember(actor: Actor, clientId: string, date?: string): Promise<WorkoutDay> {
    await this.clients.assertAccess(actor, clientId);
    return this.assemble(actor.orgId, clientId, await this.dayRoutine(actor.orgId, clientId, date), false);
  }

  // ---------------------------------------------------------------------------
  // Registrar
  // ---------------------------------------------------------------------------

  private async editableDay(orgId: string, clientId: string, date: string): Promise<DayRoutine> {
    const d = await this.dayRoutine(orgId, clientId, date);
    const back = daysBetween(date, d.today);
    if (back < 0) throw invalid({ date: 'Todavía no llega ese día.' });
    if (back > CHECKLIST_BACKFILL_DAYS) throw invalid({ date: `Solo podés registrar hoy y los ${CHECKLIST_BACKFILL_DAYS} días anteriores.` });
    return d;
  }

  async log(actor: Actor, input: WorkoutLogInput): Promise<WorkoutDay> {
    const clientId = this.clientOf(actor);
    const d = await this.editableDay(actor.orgId, clientId, input.date);
    if (!d.routine) throw conflict('No tenés una rutina vigente ese día.');
    const session = d.routine.sessions.find((s) => s.id === input.sessionId);
    if (!session) throw ApiError.notFound('Esa sesión no está en tu rutina de ese día.');
    const allowed = new Set(session.exercises.map((e) => e.id));
    const fields: Record<string, string> = {};
    const seen = new Set<string>();
    input.exercises.forEach((e, i) => {
      if (!allowed.has(e.routineExerciseId)) fields[`exercises.${i}.routineExerciseId`] = 'Ese ejercicio no es de esta sesión.';
      else if (seen.has(e.routineExerciseId)) fields[`exercises.${i}.routineExerciseId`] = 'Ese ejercicio está repetido.';
      seen.add(e.routineExerciseId);
    });
    if (Object.keys(fields).length) throw invalid(fields);

    const tx = this.db.tx();
    const values = {
      routineId: d.routine.id,
      status: input.status,
      perceivedEffort: input.status === 'skipped' ? null : (input.perceivedEffort ?? null),
      rating: input.rating ?? null,
      durationMin: input.status === 'skipped' ? null : (input.durationMin ?? null),
      comment: input.comment ?? null,
      completedAt: input.status === 'completed' ? sql`now()` : null,
      recordedBy: actor.userId,
    };
    const [row] = await tx
      .insert(workoutLogs)
      .values({ organizationId: actor.orgId, id: uuidv7(), clientId, sessionId: session.id, performedOn: input.date, ...values })
      .onConflictDoUpdate({
        target: [workoutLogs.organizationId, workoutLogs.clientId, workoutLogs.sessionId, workoutLogs.performedOn],
        set: values,
      })
      .returning({ id: workoutLogs.id });
    await tx.delete(workoutLogExercises).where(and(eq(workoutLogExercises.organizationId, actor.orgId), eq(workoutLogExercises.workoutLogId, row!.id)));
    const lines = input.status === 'skipped' ? [] : input.exercises;
    if (lines.length) {
      await tx.insert(workoutLogExercises).values(
        lines.map((e) => ({
          organizationId: actor.orgId,
          workoutLogId: row!.id,
          routineExerciseId: e.routineExerciseId,
          completed: e.completed,
          setsDone: e.sets.map((s): WorkoutSet => ({ reps: s.reps ?? null, loadKg: s.loadKg ?? null })),
          note: e.note ?? null,
        })),
      );
    }
    await this.changed(actor.orgId, clientId, input.date);
    return this.assemble(actor.orgId, clientId, d, true);
  }

  async remove(actor: Actor, input: WorkoutLogDelete): Promise<WorkoutDay> {
    const clientId = this.clientOf(actor);
    const d = await this.editableDay(actor.orgId, clientId, input.date);
    const deleted = await this.db
      .tx()
      .delete(workoutLogs)
      .where(
        and(
          eq(workoutLogs.organizationId, actor.orgId),
          eq(workoutLogs.clientId, clientId),
          eq(workoutLogs.sessionId, input.sessionId),
          eq(workoutLogs.performedOn, input.date),
        ),
      )
      .returning({ id: workoutLogs.id });
    if (!deleted.length) throw ApiError.notFound('No encontramos ese registro.');
    await this.changed(actor.orgId, clientId, input.date);
    return this.assemble(actor.orgId, clientId, d, true);
  }

  private async changed(orgId: string, clientId: string, date: string): Promise<void> {
    for (const l of this.listeners) await l(orgId, clientId, date);
  }

  // ---------------------------------------------------------------------------
  // Historial
  // ---------------------------------------------------------------------------

  private async history(orgId: string, clientId: string, query: WorkoutHistoryQuery): Promise<Page<WorkoutLog>> {
    const where = [eq(workoutLogs.organizationId, orgId), eq(workoutLogs.clientId, clientId)];
    if (query.cursor) {
      const c = decodeCursor(query.cursor);
      if (!c) throw invalid({ cursor: 'La página pedida no es válida.' });
      where.push(sql`(${workoutLogs.performedOn}, ${workoutLogs.id}) < (${c[0]}::date, ${c[1]}::uuid)`);
    }
    const rows = await this.db
      .tx()
      .select()
      .from(workoutLogs)
      .where(and(...where))
      .orderBy(desc(workoutLogs.performedOn), desc(workoutLogs.id))
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    return { items: await this.toLogs(orgId, page), nextCursor: rows.length > query.limit && last ? encodeCursor(last) : null };
  }

  historyForClient(actor: Actor, query: WorkoutHistoryQuery): Promise<Page<WorkoutLog>> {
    return this.history(actor.orgId, this.clientOf(actor), query);
  }

  async historyForMember(actor: Actor, clientId: string, query: WorkoutHistoryQuery): Promise<Page<WorkoutLog>> {
    await this.clients.assertAccess(actor, clientId);
    return this.history(actor.orgId, clientId, query);
  }

  /**
   * «Entrenamientos» (D158): los clientes que el actor atiende, con su rutina y
   * lo último que registraron. Una página de clientes y dos consultas por lote.
   */
  async clientsOverview(actor: Actor, query: TrainingClientsQuery): Promise<Page<TrainingClientRow>> {
    const { routine, ...rest } = query;
    const page = await this.clients.list(
      actor,
      { ...rest, status: 'current', mine: false },
      {
        inCareOnly: true,
        where: (clientId) => {
          if (routine === 'all') return undefined;
          const active = this.routines.hasActiveCondition(actor.orgId, clientId);
          return routine === 'with' ? active : sql`NOT ${active}`;
        },
      },
    );
    const ids = page.items.map((c) => c.id);
    const [current, last] = [await this.routines.currentByClient(actor.orgId, ids), await this.lastByClient(actor.orgId, ids)];
    return {
      items: page.items.map((client) => ({
        client,
        active: current.get(client.id)?.active ?? null,
        draft: current.get(client.id)?.draft ?? null,
        lastWorkout: last.get(client.id) ?? null,
      })),
      nextCursor: page.nextCursor,
    };
  }

  /** Última sesión hecha de cada cliente: una búsqueda en el índice por cliente. */
  private async lastByClient(orgId: string, clientIds: readonly string[]): Promise<Map<string, NonNullable<TrainingClientRow['lastWorkout']>>> {
    if (!clientIds.length) return new Map();
    const result = await this.db.tx().execute<{ client_id: string; performed_on: string; status: string; session_name: string }>(sql`
      SELECT c.id AS client_id, l.performed_on::text AS performed_on, l.status, s.name AS session_name
        FROM unnest(string_to_array(${clientIds.join(',')}, ',')::uuid[]) AS c(id)
        CROSS JOIN LATERAL (
          SELECT wl.performed_on, wl.status, wl.session_id
            FROM workout_logs wl
           WHERE wl.organization_id = ${orgId}::uuid AND wl.client_id = c.id AND wl.status <> 'skipped'
           ORDER BY wl.performed_on DESC
           LIMIT 1
        ) l
        JOIN routine_sessions s ON s.organization_id = ${orgId}::uuid AND s.id = l.session_id`);
    return new Map(result.rows.map((r) => [r.client_id, { performedOn: r.performed_on, sessionName: r.session_name, status: r.status as WorkoutStatus }]));
  }

  // ---------------------------------------------------------------------------
  // Para la adherencia (uso interno: quien llama ya verificó el acceso)
  // ---------------------------------------------------------------------------

  /**
   * Sesiones planificadas y hechas por día entre from y to (D68), en tres
   * consultas: rutinas, sesiones y un conteo agrupado de los registros.
   */
  async adherenceCounts(orgId: string, clientId: string, from: string, to: string, timeZone: string): Promise<Map<string, WorkoutDayCounts>> {
    const spans = await this.routines.publishedBetween(orgId, clientId, from, to);
    const done = await this.db
      .tx()
      .select({ day: workoutLogs.performedOn, status: workoutLogs.status, n: sql<number>`count(*)::int` })
      .from(workoutLogs)
      .where(and(eq(workoutLogs.organizationId, orgId), eq(workoutLogs.clientId, clientId), sql`${workoutLogs.performedOn} BETWEEN ${from}::date AND ${to}::date`))
      .groupBy(workoutLogs.performedOn, workoutLogs.status);
    const doneBy = new Map<string, number>();
    for (const r of done) if (counts(r.status)) doneBy.set(r.day, (doneBy.get(r.day) ?? 0) + r.n);
    const result = new Map<string, WorkoutDayCounts>();
    for (let day = from; day <= to; day = addDaysIso(day, 1)) {
      const span = coveringSpan(spans, day, timeZone);
      const wd = weekdayMondayZero(day);
      result.set(day, {
        routineId: span?.id ?? null,
        workoutsPlanned: span ? span.sessionDays.filter((m) => hasWeekday(m, wd)).length : 0,
        workoutsDone: doneBy.get(day) ?? 0,
      });
    }
    return result;
  }
}
