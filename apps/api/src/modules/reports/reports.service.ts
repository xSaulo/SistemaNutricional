import { HttpStatus, Injectable } from '@nestjs/common';
import {
  addDaysIso,
  average,
  type ClientsReport,
  type ClientsReportQuery,
  dateInZone,
  ERROR_CODES,
  type ProgressReport,
  type ProgressReportQuery,
  REPORT_CHART_METRICS,
  REPORT_METRICS,
  REPORT_QUESTION_TYPES,
  type ReportQuestion,
  type ReportQuestionnaireWeek,
  OVERVIEW_COUNT_CAP,
  type TeamOverview,
  weeklyAdherence,
  zonedDateTimeToUtc,
} from '@sn/shared';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { ChecklistService } from '../checklist/checklist.service';
import { ClientsService } from '../clients/clients.service';
import { MeasurementsService } from '../measurements/measurements.service';
import { OrganizationsService } from '../platform/organizations.service';
import { QuestionnairesService } from '../questionnaires/questionnaires.service';

type Sections = { measurements: boolean; adherence: boolean; questionnaire: boolean };

/**
 * Reportes de avance (D84 a D86). No tienen tablas propias: piden a cada
 * módulo lo que ya guarda (mediciones, cumplimiento diario y cuestionario) y
 * lo arman. Cada parte sale solo si quien consulta tiene el permiso de verla.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly clients: ClientsService,
    private readonly organizations: OrganizationsService,
    private readonly measurements: MeasurementsService,
    private readonly checklist: ChecklistService,
    private readonly questionnaires: QuestionnairesService,
  ) {}

  private sectionsOf(actor: Actor): Sections {
    return {
      measurements: actor.permissions.has('measurements.read'),
      adherence: actor.permissions.has('adherence.read'),
      questionnaire: actor.permissions.has('questionnaires.read'),
    };
  }

  private async timeZone(orgId: string): Promise<string> {
    return (await this.organizations.getAccessInfo(orgId))?.timezone ?? 'America/Costa_Rica';
  }

  async progressForMember(actor: Actor, clientId: string, query: ProgressReportQuery): Promise<ProgressReport> {
    await this.clients.assertAccess(actor, clientId);
    return this.progress(actor.orgId, clientId, query, this.sectionsOf(actor));
  }

  /** El cliente ve su propio avance completo. */
  async progressForClient(actor: Actor, query: ProgressReportQuery): Promise<ProgressReport> {
    if (!actor.clientId) throw new ApiError(HttpStatus.FORBIDDEN, ERROR_CODES.FORBIDDEN, 'Esta sección es del portal del cliente.');
    return this.progress(actor.orgId, actor.clientId, query, { measurements: true, adherence: true, questionnaire: true });
  }

  private async progress(orgId: string, clientId: string, query: ProgressReportQuery, sections: Sections): Promise<ProgressReport> {
    const tz = await this.timeZone(orgId);
    const client = await this.clients.nameOf(orgId, clientId);
    const today = dateInZone(tz);
    const to = query.to ?? today;
    const from = query.from ?? addDaysIso(to, -(query.days - 1));
    const start = zonedDateTimeToUtc(from, '00:00', tz);
    const end = zonedDateTimeToUtc(addDaysIso(to, 1), '00:00', tz);

    const measurements = sections.measurements
      ? await this.measurements.progress(orgId, clientId, REPORT_METRICS, REPORT_CHART_METRICS, start, end)
      : null;

    let adherence: ProgressReport['adherence'] = null;
    if (sections.adherence) {
      const report = await this.checklist.adherenceBetween(orgId, clientId, { from, to });
      const { weeks, totals } = weeklyAdherence(report.days);
      adherence = { formula: report.formula, averagePct: report.averagePct, daysCounted: report.daysCounted, weeks, totals };
    }

    let questionnaire: ProgressReport['questionnaire'] = null;
    if (sections.questionnaire) {
      const cmp = await this.questionnaires.reportBetween(orgId, clientId, from, to);
      const numeric = cmp.questions.filter((q) => REPORT_QUESTION_TYPES.includes(q.questionType));
      const weeks: ReportQuestionnaireWeek[] = cmp.responses.map((r) => ({
        periodStart: r.periodStart,
        status: r.status,
        answers: Object.fromEntries(numeric.map((q) => [q.key, typeof r.answers[q.key] === 'number' ? (r.answers[q.key] as number) : null])),
      }));
      const submitted = weeks.filter((w) => w.status === 'submitted');
      const questions: ReportQuestion[] = numeric.map((q) => {
        const values = submitted.map((w) => w.answers[q.key]).filter((v): v is number => v !== null);
        return { ...q, average: average(values), first: values[0] ?? null, last: values[values.length - 1] ?? null };
      });
      questionnaire = { questions, weeks, submitted: submitted.length, total: weeks.length };
    }

    return {
      client,
      from,
      to,
      today,
      generatedAt: new Date().toISOString(),
      measurements,
      adherence,
      questionnaire,
    };
  }

  /**
   * Cifras del Inicio: clientes en atención, cumplimiento promedio de los
   * últimos 7 días terminados y cuestionarios por revisar, sobre todos los
   * clientes que la persona ve.
   */
  async teamOverview(actor: Actor): Promise<TeamOverview> {
    const sections = this.sectionsOf(actor);
    const today = dateInZone(await this.timeZone(actor.orgId));
    const from = addDaysIso(today, -7);
    const to = addDaysIso(today, -1);
    const [clientsInCare, adherence, questionnairesToReview] = await Promise.all([
      this.clients.countInCare(actor, OVERVIEW_COUNT_CAP),
      sections.adherence ? this.checklist.averageAcross(actor.orgId, from, to, (col) => this.clients.inCareClientCondition(actor, col)) : null,
      sections.questionnaire ? this.questionnaires.toReviewCount(actor, OVERVIEW_COUNT_CAP) : null,
    ]);
    return { from, to, clientsInCare, adherence, questionnairesToReview };
  }

  /**
   * Resumen de los clientes que cada quien atiende (el mismo alcance y orden
   * de la lista de clientes), con cumplimiento, peso y cuestionario de los
   * últimos días. Una consulta por parte para toda la página.
   */
  async clientsOverview(actor: Actor, query: ClientsReportQuery): Promise<ClientsReport> {
    const sections = this.sectionsOf(actor);
    const tz = await this.timeZone(actor.orgId);
    const today = dateInZone(tz);
    const from = addDaysIso(today, -query.days);
    const to = addDaysIso(today, -1);
    const page = await this.clients.list(actor, query);
    const ids = page.items.map((c) => c.id);
    const [adherence, measurements, questionnaire] = await Promise.all([
      sections.adherence ? this.checklist.summaries(actor.orgId, ids, from, to) : null,
      sections.measurements ? this.measurements.summaries(actor.orgId, ids, zonedDateTimeToUtc(from, '00:00', tz)) : null,
      sections.questionnaire ? this.questionnaires.latestByClient(actor.orgId, ids) : null,
    ]);
    return {
      from,
      to,
      days: query.days,
      sections,
      items: page.items.map((client) => ({
        client,
        adherence: adherence ? (adherence.get(client.id) ?? { averagePct: null, daysRecorded: 0, workoutsPlanned: 0, workoutsDone: 0 }) : null,
        measurements: measurements ? (measurements.get(client.id) ?? { lastMeasuredAt: null, weight: null, weightChange: null }) : null,
        questionnaire: questionnaire?.get(client.id) ?? null,
      })),
      nextCursor: page.nextCursor,
    };
  }
}
