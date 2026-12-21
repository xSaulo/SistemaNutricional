import { Injectable } from '@nestjs/common';
import {
  buildOnboarding,
  type ClientListQuery,
  type ClientOnboarding,
  type ClientOnboardingRow,
  type ClientSummary,
  type Page,
  type Permission,
  RECORD_CONSENT_KINDS,
} from '@sn/shared';
import type { Actor } from '../../common/context/request-context';
import { AppointmentsService } from '../appointments/appointments.service';
import { ClientsService } from '../clients/clients.service';
import { MeasurementsService } from '../measurements/measurements.service';
import { MealPlansService } from '../nutrition/meal-plans.service';
import { QuestionnairesService } from '../questionnaires/questionnaires.service';
import { ConsentsService } from '../records/consents.service';
import { ConsultationsService } from '../records/consultations.service';
import { RecordsService } from '../records/records.service';
import { RoutinesService } from '../training/routines.service';

/**
 * Arranque del cliente (D144). No tiene tablas: pide a cada módulo lo que ya
 * guarda, por lotes, y arma los pasos con `buildOnboarding`. Un paso que quien
 * consulta no puede ver no se pide ni se muestra.
 */
@Injectable()
export class OnboardingService {
  constructor(
    private readonly clients: ClientsService,
    private readonly consents: ConsentsService,
    private readonly records: RecordsService,
    private readonly consultations: ConsultationsService,
    private readonly measurements: MeasurementsService,
    private readonly mealPlans: MealPlansService,
    private readonly routines: RoutinesService,
    private readonly questionnaires: QuestionnairesService,
    private readonly appointments: AppointmentsService,
  ) {}

  async forClient(actor: Actor, clientId: string): Promise<ClientOnboarding> {
    const client = await this.clients.summaryOf(actor, clientId);
    return (await this.build(actor, [client])).get(client.id)!;
  }

  /** La lista de clientes (mismos filtros y páginas) con el arranque de cada uno. */
  async list(actor: Actor, query: ClientListQuery): Promise<Page<ClientOnboardingRow>> {
    const page = await this.clients.list(actor, query);
    const built = await this.build(actor, page.items);
    return { items: page.items.map((client) => ({ client, onboarding: built.get(client.id)! })), nextCursor: page.nextCursor };
  }

  private async build(actor: Actor, items: readonly ClientSummary[]): Promise<Map<string, ClientOnboarding>> {
    const org = actor.orgId;
    const ids = items.map((c) => c.id);
    const can = (p: Permission) => actor.permissions.has(p);
    const records = can('records.read');
    const [consents, intake, consultations, measurements, plans, routines, schedules, nextAppointments] = await Promise.all([
      this.consents.recordConsentsGranted(org, ids),
      records ? this.records.intakeProgress(org, ids) : null,
      records ? this.consultations.countsByClient(org, ids) : null,
      can('measurements.read') ? this.measurements.sessionCounts(org, ids) : null,
      can('nutrition.plans.read') ? this.mealPlans.planStateByClient(org, ids) : null,
      can('training.routines.read') ? this.routines.routineStateByClient(org, ids) : null,
      can('questionnaires.read') ? this.questionnaires.activeScheduleClients(org, ids) : null,
      can('appointments.manage') ? this.appointments.nextByClient(org, ids) : null,
    ]);
    const out = new Map<string, ClientOnboarding>();
    for (const c of items) {
      const i = intake?.get(c.id);
      out.set(
        c.id,
        buildOnboarding({
          consents: { granted: consents.get(c.id) ?? 0, required: RECORD_CONSENT_KINDS.length },
          intake: intake ? { hasGoals: !!i?.hasGoals, hasActivity: !!i?.hasActivity, started: !!i } : undefined,
          consultations: consultations ? (consultations.get(c.id) ?? { count: 0, lastAt: null }) : undefined,
          measurements: measurements ? (measurements.get(c.id) ?? { count: 0, lastAt: null }) : undefined,
          mealPlan: plans ? (plans.get(c.id) ?? 'none') : undefined,
          routine: routines ? (routines.get(c.id) ?? 'none') : undefined,
          portal: { access: c.hasPortalAccess, hasEmail: !!c.email },
          questionnaire: schedules ? { active: schedules.has(c.id) } : undefined,
          appointment: nextAppointments ? (nextAppointments.get(c.id) ?? null) : undefined,
        }),
      );
    }
    return out;
  }
}
