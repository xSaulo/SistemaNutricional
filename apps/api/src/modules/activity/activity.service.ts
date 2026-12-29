import { Injectable } from '@nestjs/common';
import { addDaysIso, type ClientDayActivity, dateInZone, type Permission, zonedDateTimeToUtc } from '@sn/shared';
import type { Actor } from '../../common/context/request-context';
import { ChecklistService } from '../checklist/checklist.service';
import { ClientsService } from '../clients/clients.service';
import { MessagingService } from '../messaging/messaging.service';
import { PhotosService, type RequestMeta } from '../photos/photos.service';
import { OrganizationsService } from '../platform/organizations.service';
import { QuestionnairesService } from '../questionnaires/questionnaires.service';
import { WorkoutsService } from '../training/workouts.service';

/**
 * Seguimiento del día (D160). No tiene tablas: pide a cada módulo lo suyo de
 * ese día (en la zona de la organización) y lo junta. Una parte que quien
 * consulta no puede ver no se pide y va en null.
 */
@Injectable()
export class ActivityService {
  constructor(
    private readonly clients: ClientsService,
    private readonly organizations: OrganizationsService,
    private readonly checklist: ChecklistService,
    private readonly workouts: WorkoutsService,
    private readonly photos: PhotosService,
    private readonly questionnaires: QuestionnairesService,
    private readonly messaging: MessagingService,
  ) {}

  async dayForMember(actor: Actor, clientId: string, date: string | undefined, meta: RequestMeta): Promise<ClientDayActivity> {
    await this.clients.assertAccess(actor, clientId);
    const timeZone = (await this.organizations.getAccessInfo(actor.orgId))?.timezone ?? 'America/Costa_Rica';
    const today = dateInZone(timeZone);
    const day = date ?? today;
    const from = zonedDateTimeToUtc(day, '00:00', timeZone);
    const to = zonedDateTimeToUtc(addDaysIso(day, 1), '00:00', timeZone);
    const can = (p: Permission) => actor.permissions.has(p);

    // Una sola transacción: las partes van en orden para no cruzar consultas.
    const checklist = can('adherence.read') ? await this.checklist.dayForMember(actor, clientId, day) : null;
    const workoutDay = can('training.routines.read') ? await this.workouts.dayForMember(actor, clientId, day) : null;
    const photos = can('photos.read') ? await this.photos.uploadedBetween(actor, clientId, from, to, meta) : null;
    const questionnaires = can('questionnaires.read') ? await this.questionnaires.submittedBetween(actor, clientId, day, from, to) : null;
    const messages = can('messages.manage') ? await this.messaging.teamDigest(actor, clientId, from, to, meta) : null;

    return {
      date: day,
      today,
      checklist,
      training: workoutDay
        ? {
            routineName: workoutDay.routine?.name ?? null,
            sessions: workoutDay.sessions
              .filter((s) => s.planned || s.log)
              .map((s) => ({ sessionId: s.session.id, name: s.session.name, planned: s.planned, log: s.log })),
          }
        : null,
      photos,
      questionnaires,
      messages,
    };
  }
}
