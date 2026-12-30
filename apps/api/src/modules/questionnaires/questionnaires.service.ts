import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  addDaysIso,
  answerFromStored,
  AnswerValue,
  checkAnswer,
  dateInZone,
  ERROR_CODES,
  latestOccurrence,
  manualOccurrence,
  mondayOf,
  nextOccurrence,
  Page,
  PortalQuestionnaire,
  QuestionnaireCadence,
  QuestionnaireComparison,
  QuestionnaireHistoryQuery,
  QuestionnaireOverview,
  QuestionnaireResponse,
  QuestionnaireResponseSummary,
  QuestionnaireReviewInput,
  QuestionnaireReviewItem,
  QuestionnaireSchedule,
  QuestionnaireScheduleData,
  QuestionnaireSubmit,
  StoredAnswer,
  type ClientQuestionnaireSummary,
  type QuestionnaireResponseStatus,
  organizationAccess,
} from '@sn/shared';
import { and, asc, desc, eq, inArray, isNull, lte, sql, SQL } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { safeErrorSummary } from '../../common/http/db-errors';
import { DatabaseService } from '../../database/database.service';
import { ExportRow, forExport, groupRows } from '../../database/export-rows';
import { clientQuestionnaireSchedules, questionnaireAnswers, questionnaireQuestions, questionnaireResponses } from '../../database/schema';
import { ClientsService } from '../clients/clients.service';
import { IamService } from '../iam/iam.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OrganizationsService } from '../platform/organizations.service';
import { QuestionnaireTemplatesService, TemplateVersionInfo } from './templates.service';

type ScheduleRow = typeof clientQuestionnaireSchedules.$inferSelect;
type ResponseRow = typeof questionnaireResponses.$inferSelect;

const invalid = (fields: Record<string, string>) => new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Revisá las respuestas marcadas.', fields);
const conflict = (message: string) => new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, message);
const iso = (d: Date | null) => (d ? d.toISOString() : null);
const hhmm = (t: string) => t.slice(0, 5);

function encodeCursor(a: string, id: string): string {
  return Buffer.from(JSON.stringify([a, id])).toString('base64url');
}

function decodeCursor(cursor: string, first: RegExp): [string, string] | null {
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && v.length === 2 && first.test(v[0]) && /^[0-9a-f-]{36}$/i.test(v[1])) return v as [string, string];
  } catch {
    // cursor dañado
  }
  return null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT_RE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;

function cadenceOf(s: ScheduleRow): QuestionnaireCadence {
  return {
    dayOfWeek: s.dayOfWeek,
    sendTime: hhmm(s.sendTime),
    everyNWeeks: s.everyNWeeks,
    startsOn: s.startsOn,
    responseWindowHours: s.responseWindowHours,
  };
}

/** El cliente todavía puede contestarlo o corregirlo (hasta el plazo y mientras nadie lo revise). */
const isEditable = (r: ResponseRow, now: Date) =>
  r.dueAt.getTime() > now.getTime() && (r.status === 'pending' || (r.status === 'submitted' && !r.reviewedAt));

/** Horarios revisados por vuelta del trabajador. */
const SEND_BATCH = 100;

/**
 * Horario y respuestas del cuestionario semanal (D71 a D75).
 *
 * El trabajador crea el cuestionario de la semana a su hora y le avisa al
 * cliente (`sendDue`, D82). Además se pone al día al leer, con la misma regla,
 * por si el trabajador estuvo detenido.
 */
@Injectable()
export class QuestionnairesService {
  private readonly logger = new Logger('Cuestionarios');

  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly organizations: OrganizationsService,
    private readonly iam: IamService,
    private readonly templates: QuestionnaireTemplatesService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Le avisa al cliente que tiene un cuestionario por contestar (si entra al portal). */
  private async announceToClient(orgId: string, clientId: string, responseId: string): Promise<void> {
    const target = (await this.clients.portalTargets(orgId, [clientId])).get(clientId);
    if (!target?.userId || target.status !== 'active') return;
    await this.notifications.notify({
      orgId,
      userId: target.userId,
      clientId,
      category: 'questionnaires',
      title: 'Tenés un cuestionario nuevo',
      body: 'Contestalo en tu portal; son unos minutos.',
      url: '/portal/cuestionario',
      dedupeKey: `questionnaire:${responseId}`,
    });
  }

  /** Le avisa al equipo del cliente que llegó una respuesta. */
  private async announceToTeam(orgId: string, clientId: string, responseId: string): Promise<void> {
    const userIds = await this.clients.careTeamUserIds(orgId, clientId);
    if (!userIds.length) return;
    const name = (await this.clients.portalTargets(orgId, [clientId])).get(clientId)?.name ?? 'Un cliente';
    for (const userId of userIds)
      await this.notifications.notify({
        orgId,
        userId,
        clientId,
        category: 'questionnaires',
        title: `${name} contestó su cuestionario`,
        body: 'Ya está en «Por revisar».',
        url: `/app/clientes/${clientId}?seccion=cuestionario&respuesta=${responseId}`,
      });
  }

  private async timeZone(orgId: string): Promise<string> {
    const org = await this.organizations.getAccessInfo(orgId);
    return org?.timezone ?? 'America/Costa_Rica';
  }

  private portalClientId(actor: Actor): string {
    if (actor.kind !== 'client' || !actor.clientId) throw ApiError.forbidden();
    return actor.clientId;
  }

  // ---------------------------------------------------------------------------
  // Horario
  // ---------------------------------------------------------------------------

  private async scheduleRow(orgId: string, clientId: string): Promise<ScheduleRow | null> {
    const [row] = await this.db
      .tx()
      .select()
      .from(clientQuestionnaireSchedules)
      .where(and(eq(clientQuestionnaireSchedules.organizationId, orgId), eq(clientQuestionnaireSchedules.clientId, clientId)))
      .limit(1);
    return row ?? null;
  }

  private scheduleDto(s: ScheduleRow, info: TemplateVersionInfo | undefined): QuestionnaireSchedule {
    return {
      id: s.id,
      templateId: s.templateId,
      templateName: info?.name ?? 'Cuestionario',
      templateVersion: info?.version ?? 1,
      dayOfWeek: s.dayOfWeek,
      sendTime: hhmm(s.sendTime),
      everyNWeeks: s.everyNWeeks,
      responseWindowHours: s.responseWindowHours,
      startsOn: s.startsOn,
      isActive: s.isActive,
      nextSendAt: s.isActive ? iso(s.nextSendAt) : null,
      updatedAt: s.updatedAt.toISOString(),
    };
  }

  /**
   * Pone al día el cuestionario del cliente: crea el de la semana si ya le
   * tocó y sigue abierto, marca sin contestar los que vencieron y corre el
   * próximo envío. Quien llama ya verificó el acceso.
   */
  /** Exportación (módulo privacy): cada cuestionario con sus respuestas y el texto de cada pregunta. */
  async exportData(orgId: string, clientId: string): Promise<ExportRow[]> {
    const tx = this.db.tx();
    const responses = forExport(
      await tx
        .select()
        .from(questionnaireResponses)
        .where(and(eq(questionnaireResponses.organizationId, orgId), eq(questionnaireResponses.clientId, clientId)))
        .orderBy(asc(questionnaireResponses.createdAt)),
    );
    if (!responses.length) return [];
    const answers = forExport(
      await tx
        .select({ answer: questionnaireAnswers, prompt: questionnaireQuestions.prompt })
        .from(questionnaireAnswers)
        .innerJoin(questionnaireQuestions, eq(questionnaireQuestions.id, questionnaireAnswers.questionId))
        .where(and(eq(questionnaireAnswers.organizationId, orgId), eq(questionnaireAnswers.clientId, clientId)))
        .then((rows) => rows.map((r) => ({ ...r.answer, prompt: r.prompt }))),
    );
    const by = groupRows(answers, 'responseId');
    return responses.map((r) => ({ ...r, answers: by.get(r.id as string) ?? [] }));
  }

  async ensureCurrent(orgId: string, clientId: string, now: Date = new Date()): Promise<ScheduleRow | null> {
    const tx = this.db.tx();
    let s = await this.scheduleRow(orgId, clientId);
    if (s?.isActive) {
      const tz = await this.timeZone(orgId);
      const occ = latestOccurrence(cadenceOf(s), tz, now);
      // Solo envíos que tocaron cuando el horario ya existía; antes de eso está "Enviar ahora".
      if (occ && occ.dueAt.getTime() > now.getTime() && occ.sendAt.getTime() >= s.createdAt.getTime()) {
        const [created] = await tx
          .insert(questionnaireResponses)
          .values({
            organizationId: orgId,
            clientId,
            templateId: s.templateId,
            scheduleId: s.id,
            periodStart: occ.periodStart,
            sentAt: occ.sendAt,
            dueAt: occ.dueAt,
            status: 'pending',
          })
          .onConflictDoNothing()
          .returning({ id: questionnaireResponses.id });
        if (created) await this.announceToClient(orgId, clientId, created.id);
      }
      if (!s.nextSendAt || s.nextSendAt.getTime() <= now.getTime()) {
        const next = nextOccurrence(cadenceOf(s), tz, now);
        const [updated] = await tx
          .update(clientQuestionnaireSchedules)
          .set({ nextSendAt: next.sendAt })
          .where(and(eq(clientQuestionnaireSchedules.organizationId, orgId), eq(clientQuestionnaireSchedules.id, s.id)))
          .returning();
        s = updated ?? s;
      }
    }
    await tx
      .update(questionnaireResponses)
      .set({ status: 'expired' })
      .where(
        and(
          eq(questionnaireResponses.organizationId, orgId),
          eq(questionnaireResponses.clientId, clientId),
          eq(questionnaireResponses.status, 'pending'),
          lte(questionnaireResponses.dueAt, now),
        ),
      );
    return s ?? null;
  }

  async overview(actor: Actor, clientId: string): Promise<QuestionnaireOverview> {
    await this.clients.assertAccess(actor, clientId);
    const schedule = await this.ensureCurrent(actor.orgId, clientId);
    const [latest] = await this.db
      .tx()
      .select()
      .from(questionnaireResponses)
      .where(and(eq(questionnaireResponses.organizationId, actor.orgId), eq(questionnaireResponses.clientId, clientId)))
      .orderBy(desc(questionnaireResponses.periodStart))
      .limit(1);
    const [{ n } = { n: 0 }] = await this.db
      .tx()
      .select({ n: sql<number>`count(*)::int` })
      .from(questionnaireResponses)
      .where(
        and(
          eq(questionnaireResponses.organizationId, actor.orgId),
          eq(questionnaireResponses.clientId, clientId),
          eq(questionnaireResponses.status, 'submitted'),
          isNull(questionnaireResponses.reviewedAt),
        ),
      );
    const infos = await this.templates.versions([schedule?.templateId, latest?.templateId].filter((v): v is string => !!v));
    return {
      schedule: schedule ? this.scheduleDto(schedule, infos.get(schedule.templateId)) : null,
      timeZone: await this.timeZone(actor.orgId),
      latest: latest ? (await this.summaries(actor.orgId, [latest], infos))[0]! : null,
      toReview: n,
    };
  }

  async saveSchedule(actor: Actor, clientId: string, input: QuestionnaireScheduleData): Promise<QuestionnaireOverview> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    await this.templates.assignable(actor, input.templateId);
    const tz = await this.timeZone(actor.orgId);
    const existing = await this.scheduleRow(actor.orgId, clientId);
    const startsOn = input.startsOn ?? existing?.startsOn ?? dateInZone(tz);
    const values = {
      templateId: input.templateId,
      dayOfWeek: input.dayOfWeek,
      sendTime: input.sendTime,
      everyNWeeks: input.everyNWeeks,
      responseWindowHours: input.responseWindowHours,
      startsOn,
      isActive: input.isActive,
    };
    const nextSendAt = input.isActive ? nextOccurrence(values, tz).sendAt : null;
    if (existing) {
      await this.db
        .tx()
        .update(clientQuestionnaireSchedules)
        .set({ ...values, nextSendAt })
        .where(and(eq(clientQuestionnaireSchedules.organizationId, actor.orgId), eq(clientQuestionnaireSchedules.id, existing.id)));
    } else {
      await this.db
        .tx()
        .insert(clientQuestionnaireSchedules)
        .values({ organizationId: actor.orgId, clientId, ...values, nextSendAt, createdBy: actor.userId });
    }
    return this.overview(actor, clientId);
  }

  /** Envía el cuestionario ya, fuera del calendario (o reabre el de la semana si se venció). */
  async sendNow(actor: Actor, clientId: string): Promise<QuestionnaireResponse> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const schedule = await this.ensureCurrent(actor.orgId, clientId);
    if (!schedule) throw conflict('Configurá primero el cuestionario de este cliente.');
    await this.templates.assignable(actor, schedule.templateId);
    const occ = manualOccurrence(schedule.responseWindowHours, await this.timeZone(actor.orgId));
    const tx = this.db.tx();
    const [existing] = await tx
      .select()
      .from(questionnaireResponses)
      .where(
        and(
          eq(questionnaireResponses.organizationId, actor.orgId),
          eq(questionnaireResponses.clientId, clientId),
          eq(questionnaireResponses.periodStart, occ.periodStart),
        ),
      )
      .limit(1);
    let row: ResponseRow;
    if (existing) {
      if (existing.status === 'pending') throw conflict('El cliente ya tiene el cuestionario de esta semana por contestar.');
      if (existing.status === 'submitted') throw conflict('El cliente ya contestó el cuestionario de esta semana.');
      // Vencido: se reabre con la versión del horario y un plazo nuevo; lo que no contestó no se guardó.
      [row] = (await tx
        .update(questionnaireResponses)
        .set({ status: 'pending', templateId: schedule.templateId, sentAt: occ.sendAt, dueAt: occ.dueAt })
        .where(and(eq(questionnaireResponses.organizationId, actor.orgId), eq(questionnaireResponses.id, existing.id)))
        .returning()) as [ResponseRow];
    } else {
      [row] = (await tx
        .insert(questionnaireResponses)
        .values({
          organizationId: actor.orgId,
          clientId,
          templateId: schedule.templateId,
          scheduleId: schedule.id,
          periodStart: occ.periodStart,
          sentAt: occ.sendAt,
          dueAt: occ.dueAt,
          status: 'pending',
        })
        .returning()) as [ResponseRow];
    }
    await this.announceToClient(actor.orgId, clientId, `${row.id}:${row.sentAt.getTime()}`);
    return this.detail(actor.orgId, row, { forClient: false });
  }

  // ---------------------------------------------------------------------------
  // Respuestas: lectura
  // ---------------------------------------------------------------------------

  private async summaries(orgId: string, rows: readonly ResponseRow[], known?: Map<string, TemplateVersionInfo>): Promise<QuestionnaireResponseSummary[]> {
    const missing = rows.map((r) => r.templateId).filter((id) => !known?.has(id));
    const infos = new Map([...(known ?? new Map<string, TemplateVersionInfo>()), ...(await this.templates.versions(missing))]);
    const names = await this.iam.namesByUser(
      orgId,
      rows.map((r) => r.reviewedBy),
    );
    const now = new Date();
    return rows.map((r) => {
      const info = infos.get(r.templateId);
      const expired = r.status === 'pending' && r.dueAt.getTime() <= now.getTime();
      return {
        id: r.id,
        clientId: r.clientId,
        templateId: r.templateId,
        templateName: info?.name ?? 'Cuestionario',
        templateVersion: info?.version ?? 1,
        periodStart: r.periodStart,
        sentAt: r.sentAt.toISOString(),
        dueAt: r.dueAt.toISOString(),
        submittedAt: iso(r.submittedAt),
        status: expired ? 'expired' : r.status,
        reviewedAt: iso(r.reviewedAt),
        reviewedByName: r.reviewedBy ? (names.get(r.reviewedBy) ?? null) : null,
        editable: isEditable(r, now),
      };
    });
  }

  private async answersOf(orgId: string, responseIds: readonly string[]): Promise<Map<string, Map<string, StoredAnswer>>> {
    const map = new Map<string, Map<string, StoredAnswer>>(responseIds.map((id) => [id, new Map()]));
    if (!responseIds.length) return map;
    const rows = await this.db
      .tx()
      .select()
      .from(questionnaireAnswers)
      .where(and(eq(questionnaireAnswers.organizationId, orgId), inArray(questionnaireAnswers.responseId, [...responseIds])));
    for (const a of rows) {
      map.get(a.responseId)?.set(a.questionId, {
        valueNumber: a.valueNumber == null ? null : Number(a.valueNumber),
        valueText: a.valueText ?? null,
        valueJson: a.valueJson ?? null,
      });
    }
    return map;
  }

  private async detail(orgId: string, row: ResponseRow, opts: { forClient: boolean }): Promise<QuestionnaireResponse> {
    const infos = await this.templates.versions([row.templateId]);
    const [summary] = await this.summaries(orgId, [row], infos);
    const questions = infos.get(row.templateId)?.questions ?? [];
    const stored = (await this.answersOf(orgId, [row.id])).get(row.id) ?? new Map();
    const answers: Record<string, AnswerValue> = {};
    for (const q of questions) {
      const s = stored.get(q.id);
      answers[q.id] = s ? answerFromStored(q.questionType, s) : null;
    }
    return { ...summary!, questions, answers, professionalNotes: opts.forClient ? null : (row.professionalNotes ?? null) };
  }

  /** `forUpdate` toma la fila hasta el final de la transacción (contestar y revisar no se pisan). */
  private async responseRow(orgId: string, clientId: string, id: string, opts: { forUpdate?: boolean } = {}): Promise<ResponseRow> {
    const query = this.db
      .tx()
      .select()
      .from(questionnaireResponses)
      .where(and(eq(questionnaireResponses.organizationId, orgId), eq(questionnaireResponses.clientId, clientId), eq(questionnaireResponses.id, id)))
      .limit(1);
    const [row] = opts.forUpdate ? await query.for('update') : await query;
    if (!row) throw ApiError.notFound('No encontramos ese cuestionario.');
    return row;
  }

  private async history(orgId: string, clientId: string, query: QuestionnaireHistoryQuery): Promise<Page<QuestionnaireResponseSummary>> {
    const where: SQL[] = [eq(questionnaireResponses.organizationId, orgId), eq(questionnaireResponses.clientId, clientId)];
    if (query.cursor) {
      const c = decodeCursor(query.cursor, DATE_RE);
      if (!c) throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'La página pedida no es válida.');
      where.push(sql`(${questionnaireResponses.periodStart}, ${questionnaireResponses.id}) < (${c[0]}::date, ${c[1]}::uuid)`);
    }
    const rows = await this.db
      .tx()
      .select()
      .from(questionnaireResponses)
      .where(and(...where))
      .orderBy(desc(questionnaireResponses.periodStart), desc(questionnaireResponses.id))
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    return {
      items: await this.summaries(orgId, page),
      nextCursor: rows.length > query.limit && last ? encodeCursor(last.periodStart, last.id) : null,
    };
  }

  async historyForMember(actor: Actor, clientId: string, query: QuestionnaireHistoryQuery): Promise<Page<QuestionnaireResponseSummary>> {
    await this.clients.assertAccess(actor, clientId);
    if (!query.cursor) await this.ensureCurrent(actor.orgId, clientId);
    return this.history(actor.orgId, clientId, query);
  }

  /**
   * Los cuestionarios que el cliente contestó en un lapso (seguimiento del día,
   * D160). La semana evaluada es anterior a la entrega, así que se busca por el
   * índice del cliente en las últimas semanas y se filtra por la hora de entrega.
   */
  async submittedBetween(actor: Actor, clientId: string, day: string, from: Date, to: Date): Promise<QuestionnaireResponseSummary[]> {
    await this.clients.assertAccess(actor, clientId);
    const rows = await this.db
      .tx()
      .select()
      .from(questionnaireResponses)
      .where(
        and(
          eq(questionnaireResponses.organizationId, actor.orgId),
          eq(questionnaireResponses.clientId, clientId),
          sql`${questionnaireResponses.periodStart} BETWEEN ${addDaysIso(day, -42)}::date AND ${day}::date`,
          sql`${questionnaireResponses.submittedAt} >= ${from.toISOString()}::timestamptz`,
          sql`${questionnaireResponses.submittedAt} < ${to.toISOString()}::timestamptz`,
        ),
      )
      .orderBy(asc(questionnaireResponses.submittedAt));
    return this.summaries(actor.orgId, rows);
  }

  async getForMember(actor: Actor, clientId: string, id: string): Promise<QuestionnaireResponse> {
    await this.clients.assertAccess(actor, clientId);
    return this.detail(actor.orgId, await this.responseRow(actor.orgId, clientId, id), { forClient: false });
  }

  /** Lo contestado y no revisado de los clientes que el actor atiende, lo más reciente primero. */
  async toReview(actor: Actor, query: QuestionnaireHistoryQuery): Promise<Page<QuestionnaireReviewItem>> {
    const where = this.toReviewWhere(actor);
    if (query.cursor) {
      const c = decodeCursor(query.cursor, INSTANT_RE);
      if (!c) throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'La página pedida no es válida.');
      where.push(sql`(${questionnaireResponses.submittedAt}, ${questionnaireResponses.id}) < (${c[0]}::timestamptz, ${c[1]}::uuid)`);
    }
    const rows = await this.db
      .tx()
      .select()
      .from(questionnaireResponses)
      .where(and(...where))
      .orderBy(desc(questionnaireResponses.submittedAt), desc(questionnaireResponses.id))
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    const [items, names] = await Promise.all([
      this.summaries(actor.orgId, page),
      this.clients.namesByClient(
        actor.orgId,
        page.map((r) => r.clientId),
      ),
    ]);
    return {
      items: items.map((s) => ({ ...s, clientName: names.get(s.clientId) ?? 'Cliente' })),
      nextCursor: rows.length > query.limit && last?.submittedAt ? encodeCursor(last.submittedAt.toISOString(), last.id) : null,
    };
  }

  /**
   * Lo que cuenta como «por revisar»: contestado, sin revisar y de un cliente
   * que el actor ve y no está archivado. Lo usan la lista y el contador, para
   * que den lo mismo.
   */
  private toReviewWhere(actor: Actor): (SQL | undefined)[] {
    return [
      eq(questionnaireResponses.organizationId, actor.orgId),
      eq(questionnaireResponses.status, 'submitted'),
      isNull(questionnaireResponses.reviewedAt),
      this.clients.visibleClientCondition(actor, questionnaireResponses.clientId),
    ];
  }

  /** Cuántos cuestionarios hay por revisar, con tope (usa el índice parcial de lo pendiente). */
  async toReviewCount(actor: Actor, cap: number): Promise<{ count: number; more: boolean }> {
    const result = await this.db.tx().execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM (
        SELECT 1 FROM ${questionnaireResponses} WHERE ${and(...this.toReviewWhere(actor))} LIMIT ${cap + 1}) t`);
    const n = result.rows[0]?.n ?? 0;
    return { count: Math.min(n, cap), more: n > cap };
  }

  /**
   * Las últimas semanas lado a lado. Las preguntas se juntan por llave entre
   * versiones de la plantilla (con el texto de la versión más nueva).
   */
  async compare(actor: Actor, clientId: string, weeks: number): Promise<QuestionnaireComparison> {
    await this.clients.assertAccess(actor, clientId);
    const today = dateInZone(await this.timeZone(actor.orgId));
    return this.comparison(actor.orgId, clientId, addDaysIso(mondayOf(today), -7 * weeks), null);
  }

  /**
   * Las semanas evaluadas entre dos fechas (por el lunes de cada una), con las
   * respuestas por llave de pregunta. Para el reporte de avance, que ya revisó
   * el acceso.
   */
  reportBetween(orgId: string, clientId: string, from: string, to: string): Promise<QuestionnaireComparison> {
    return this.comparison(orgId, clientId, mondayOf(from), to);
  }

  /** Último cuestionario de cada cliente de la página (resumen de clientes). */
  async latestByClient(orgId: string, clientIds: readonly string[]): Promise<Map<string, ClientQuestionnaireSummary>> {
    const out = new Map<string, ClientQuestionnaireSummary>();
    if (!clientIds.length) return out;
    const result = await this.db.tx().execute<{ client_id: string; period_start: string; status: string; due_at: string; reviewed_at: string | null }>(sql`
      SELECT c.id AS client_id, r.period_start::text AS period_start, r.status, r.due_at, r.reviewed_at
        FROM unnest(string_to_array(${clientIds.join(',')}, ',')::uuid[]) AS c(id)
        CROSS JOIN LATERAL (
          SELECT period_start, status, due_at, reviewed_at FROM ${questionnaireResponses}
           WHERE organization_id = ${orgId}::uuid AND client_id = c.id
           ORDER BY period_start DESC LIMIT 1) r`);
    const now = Date.now();
    for (const r of result.rows) {
      const status = (r.status === 'pending' && new Date(r.due_at).getTime() <= now ? 'expired' : r.status) as QuestionnaireResponseStatus;
      out.set(r.client_id, { periodStart: r.period_start, status, toReview: status === 'submitted' && !r.reviewed_at });
    }
    return out;
  }

  private async comparison(orgId: string, clientId: string, from: string, to: string | null): Promise<QuestionnaireComparison> {
    const rows = await this.db
      .tx()
      .select()
      .from(questionnaireResponses)
      .where(
        and(
          eq(questionnaireResponses.organizationId, orgId),
          eq(questionnaireResponses.clientId, clientId),
          sql`${questionnaireResponses.periodStart} >= ${from}::date`,
          to ? sql`${questionnaireResponses.periodStart} <= ${to}::date` : undefined,
        ),
      )
      .orderBy(asc(questionnaireResponses.periodStart));
    const infos = await this.templates.versions(rows.map((r) => r.templateId));
    const stored = await this.answersOf(
      orgId,
      rows.map((r) => r.id),
    );
    const questions = new Map<string, QuestionnaireComparison['questions'][number] & { version: number; order: number }>();
    for (const r of rows) {
      const info = infos.get(r.templateId);
      info?.questions.forEach((q, i) => {
        const prev = questions.get(q.key);
        if (!prev || info.version >= prev.version)
          questions.set(q.key, { key: q.key, prompt: q.prompt, questionType: q.questionType, scaleMin: q.scaleMin, scaleMax: q.scaleMax, version: info.version, order: i });
      });
    }
    const now = new Date();
    return {
      questions: [...questions.values()].sort((a, b) => a.order - b.order).map(({ version: _v, order: _o, ...q }) => q),
      responses: rows.map((r) => {
        const info = infos.get(r.templateId);
        const answers: Record<string, AnswerValue> = {};
        for (const q of info?.questions ?? []) {
          const s = stored.get(r.id)?.get(q.id);
          if (s) answers[q.key] = answerFromStored(q.questionType, s);
        }
        return {
          id: r.id,
          periodStart: r.periodStart,
          status: r.status === 'pending' && r.dueAt.getTime() <= now.getTime() ? 'expired' : r.status,
          submittedAt: iso(r.submittedAt),
          answers,
        };
      }),
    };
  }

  // ---------------------------------------------------------------------------
  // Revisión del profesional
  // ---------------------------------------------------------------------------

  async review(actor: Actor, clientId: string, id: string, input: QuestionnaireReviewInput): Promise<QuestionnaireResponse> {
    await this.clients.assertAccess(actor, clientId);
    const row = await this.responseRow(actor.orgId, clientId, id, { forUpdate: true });
    if (row.status !== 'submitted') throw conflict('Solo se revisa un cuestionario contestado.');
    const [updated] = await this.db
      .tx()
      .update(questionnaireResponses)
      .set({ reviewedBy: actor.userId, reviewedAt: sql`now()`, professionalNotes: input.notes ?? null })
      .where(and(eq(questionnaireResponses.organizationId, actor.orgId), eq(questionnaireResponses.id, id)))
      .returning();
    return this.detail(actor.orgId, updated!, { forClient: false });
  }

  // ---------------------------------------------------------------------------
  // Portal del cliente
  // ---------------------------------------------------------------------------

  async portal(actor: Actor): Promise<PortalQuestionnaire> {
    const clientId = this.portalClientId(actor);
    const schedule = await this.ensureCurrent(actor.orgId, clientId);
    const [latest] = await this.db
      .tx()
      .select()
      .from(questionnaireResponses)
      .where(and(eq(questionnaireResponses.organizationId, actor.orgId), eq(questionnaireResponses.clientId, clientId)))
      .orderBy(desc(questionnaireResponses.periodStart))
      .limit(1);
    const now = new Date();
    return {
      current: latest && isEditable(latest, now) ? await this.detail(actor.orgId, latest, { forClient: true }) : null,
      nextSendAt: schedule?.isActive ? iso(schedule.nextSendAt) : null,
      hasSchedule: !!schedule?.isActive,
      timeZone: await this.timeZone(actor.orgId),
    };
  }

  async historyForClient(actor: Actor, query: QuestionnaireHistoryQuery): Promise<Page<QuestionnaireResponseSummary>> {
    return this.history(actor.orgId, this.portalClientId(actor), query);
  }

  async getForClient(actor: Actor, id: string): Promise<QuestionnaireResponse> {
    const clientId = this.portalClientId(actor);
    return this.detail(actor.orgId, await this.responseRow(actor.orgId, clientId, id), { forClient: true });
  }

  /** El cliente contesta (o corrige) su cuestionario. Se guardan todas las respuestas juntas. */
  async submit(actor: Actor, id: string, input: QuestionnaireSubmit): Promise<QuestionnaireResponse> {
    const clientId = this.portalClientId(actor);
    const row = await this.responseRow(actor.orgId, clientId, id, { forUpdate: true });
    const now = new Date();
    if (row.status === 'submitted' && row.reviewedAt) throw conflict('Tu profesional ya revisó este cuestionario, así que no se puede cambiar.');
    if (row.status === 'expired' || row.dueAt.getTime() <= now.getTime()) throw conflict('Se cerró el plazo para contestar este cuestionario.');

    const questions = (await this.templates.versions([row.templateId])).get(row.templateId)?.questions ?? [];
    const byId = new Map(questions.map((q) => [q.id, q]));
    const raw = new Map<string, unknown>();
    const fields: Record<string, string> = {};
    for (const a of input.answers) {
      if (!byId.has(a.questionId)) fields[a.questionId] = 'Esa pregunta no es de este cuestionario.';
      else raw.set(a.questionId, a.value);
    }
    const toStore: (typeof questionnaireAnswers.$inferInsert)[] = [];
    for (const q of questions) {
      const result = checkAnswer(q, raw.get(q.id));
      if ('error' in result) fields[q.id] = result.error;
      else if (result.stored)
        toStore.push({
          organizationId: actor.orgId,
          responseId: row.id,
          questionId: q.id,
          clientId,
          questionKey: q.key,
          periodStart: row.periodStart,
          ...result.stored,
        });
    }
    if (Object.keys(fields).length) throw invalid(fields);

    const tx = this.db.tx();
    await tx.delete(questionnaireAnswers).where(and(eq(questionnaireAnswers.organizationId, actor.orgId), eq(questionnaireAnswers.responseId, row.id)));
    if (toStore.length) await tx.insert(questionnaireAnswers).values(toStore);
    const [updated] = await tx
      .update(questionnaireResponses)
      .set({ status: 'submitted', submittedAt: sql`now()` })
      .where(and(eq(questionnaireResponses.organizationId, actor.orgId), eq(questionnaireResponses.id, row.id)))
      .returning();
    // Solo la primera vez: las correcciones antes del plazo no vuelven a avisar.
    if (row.status === 'pending') await this.announceToTeam(actor.orgId, clientId, row.id);
    return this.detail(actor.orgId, updated!, { forClient: true });
  }

  // ---------------------------------------------------------------------------
  // Trabajador
  // ---------------------------------------------------------------------------

  /**
   * Crea los cuestionarios que ya tocaban en todas las organizaciones (rol
   * sn_system), avisa a cada cliente y marca sin contestar los vencidos.
   * Devuelve cuántos horarios revisó.
   */
  async sendDue(now: Date = new Date()): Promise<number> {
    let total = 0;
    for (;;) {
      const count = await this.db.asSystem(async (tx) => {
        const res = await tx.execute<{ organization_id: string; client_id: string }>(sql`
          SELECT organization_id, client_id FROM ${clientQuestionnaireSchedules}
           WHERE is_active AND next_send_at <= ${now}
           ORDER BY next_send_at
           LIMIT ${SEND_BATCH}
           FOR UPDATE SKIP LOCKED`);
        for (const r of res.rows) {
          const org = await this.organizations.getAccessInfo(r.organization_id);
          if (!org || organizationAccess(org.status) !== 'ok') {
            // Organización suspendida: se corre el horario sin crear nada.
            await tx
              .update(clientQuestionnaireSchedules)
              .set({ nextSendAt: nextOccurrence(await this.scheduleCadence(r.organization_id, r.client_id), org?.timezone ?? 'America/Costa_Rica', now).sendAt })
              .where(and(eq(clientQuestionnaireSchedules.organizationId, r.organization_id), eq(clientQuestionnaireSchedules.clientId, r.client_id)));
            continue;
          }
          // Cada horario en su savepoint: si uno falla, los demás del lote siguen y ese se
          // corre una hora para no repetir el mismo error cada minuto.
          try {
            await this.db.savepoint(() => this.ensureCurrent(r.organization_id, r.client_id, now));
          } catch (err) {
            this.logger.error(`No se pudo crear un cuestionario semanal: ${safeErrorSummary(err)}`);
            await tx
              .update(clientQuestionnaireSchedules)
              .set({ nextSendAt: new Date(now.getTime() + 3_600_000) })
              .where(and(eq(clientQuestionnaireSchedules.organizationId, r.organization_id), eq(clientQuestionnaireSchedules.clientId, r.client_id)));
          }
        }
        return res.rows.length;
      });
      total += count;
      if (count < SEND_BATCH) break;
    }
    await this.db.asSystem((tx) =>
      tx
        .update(questionnaireResponses)
        .set({ status: 'expired' })
        .where(and(eq(questionnaireResponses.status, 'pending'), lte(questionnaireResponses.dueAt, now))),
    );
    return total;
  }

  private async scheduleCadence(orgId: string, clientId: string): Promise<QuestionnaireCadence> {
    const row = await this.scheduleRow(orgId, clientId);
    return cadenceOf(row!);
  }

  /** Arranque (D144): clientes con el cuestionario semanal programado. Uso interno. */
  async activeScheduleClients(orgId: string, clientIds: readonly string[]): Promise<Set<string>> {
    if (!clientIds.length) return new Set();
    const rows = await this.db
      .tx()
      .select({ clientId: clientQuestionnaireSchedules.clientId })
      .from(clientQuestionnaireSchedules)
      .where(
        and(
          eq(clientQuestionnaireSchedules.organizationId, orgId),
          inArray(clientQuestionnaireSchedules.clientId, [...clientIds]),
          eq(clientQuestionnaireSchedules.isActive, true),
        ),
      );
    return new Set(rows.map((r) => r.clientId));
  }
}
