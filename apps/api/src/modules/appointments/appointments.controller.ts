import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import {
  Agenda,
  AgendaOptions,
  AgendaQuery,
  agendaQuerySchema,
  Appointment,
  AppointmentCancel,
  appointmentCancelSchema,
  AppointmentCreate,
  appointmentCreateSchema,
  AppointmentListQuery,
  appointmentListQuerySchema,
  AppointmentPage,
  AppointmentRequest,
  appointmentRequestSchema,
  AppointmentStatusInput,
  appointmentStatusSchema,
  AppointmentUpdate,
  appointmentUpdateSchema,
  Availability,
  AvailabilityInput,
  availabilityInputSchema,
  PortalAppointmentOptions,
  Service,
  ServiceInput,
  serviceInputSchema,
  SlotList,
  SlotsQuery,
  slotsQuerySchema,
} from '@sn/shared';
import { AllowKinds, CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { AppointmentsService } from './appointments.service';

const uuid = new ParseUUIDPipe();

/** Agenda del equipo: horario de atención, citas y solicitudes del portal. */
@RequirePermission('appointments.manage')
@Controller('appointments')
export class AppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Get('options')
  options(@CurrentActor() actor: Actor): Promise<AgendaOptions> {
    return this.appointments.options(actor);
  }

  @Get()
  agenda(@CurrentActor() actor: Actor, @Query(new ZodBody(agendaQuerySchema)) query: AgendaQuery): Promise<Agenda> {
    return this.appointments.agenda(actor, query);
  }

  @Get('requests')
  requests(@CurrentActor() actor: Actor): Promise<Appointment[]> {
    return this.appointments.requests(actor);
  }

  /** Espacios libres de alguien del equipo, para agendar desde Interesados (D153). */
  @Get('slots')
  slots(@CurrentActor() actor: Actor, @Query(new ZodBody(slotsQuerySchema)) query: SlotsQuery): Promise<SlotList> {
    return this.appointments.teamSlots(actor, query);
  }

  @Post()
  create(@CurrentActor() actor: Actor, @Body(new ZodBody(appointmentCreateSchema)) body: AppointmentCreate): Promise<Appointment> {
    return this.appointments.create(actor, body);
  }

  @Patch(':id')
  update(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Body(new ZodBody(appointmentUpdateSchema)) body: AppointmentUpdate): Promise<Appointment> {
    return this.appointments.update(actor, id, body);
  }

  @Post(':id/status')
  setStatus(
    @CurrentActor() actor: Actor,
    @Param('id', uuid) id: string,
    @Body(new ZodBody(appointmentStatusSchema)) body: AppointmentStatusInput,
  ): Promise<Appointment> {
    return this.appointments.setStatus(actor, id, body);
  }

  @Get('availability/:membershipId')
  availability(@CurrentActor() actor: Actor, @Param('membershipId', uuid) membershipId: string): Promise<Availability> {
    return this.appointments.getAvailability(actor, membershipId);
  }

  @Put('availability/:membershipId')
  setAvailability(
    @CurrentActor() actor: Actor,
    @Param('membershipId', uuid) membershipId: string,
    @Body(new ZodBody(availabilityInputSchema)) body: AvailabilityInput,
  ): Promise<Availability> {
    return this.appointments.setAvailability(actor, membershipId, body);
  }
}

/** Servicios de la organización: los ve quien lleva agenda; los configura quien configura la organización. */
@Controller('services')
export class ServicesController {
  constructor(private readonly appointments: AppointmentsService) {}

  @RequirePermission('appointments.manage')
  @Get()
  list(@CurrentActor() actor: Actor): Promise<Service[]> {
    return this.appointments.listServices(actor.orgId, false);
  }

  @RequirePermission('organization.manage')
  @Post()
  create(@CurrentActor() actor: Actor, @Body(new ZodBody(serviceInputSchema)) body: ServiceInput): Promise<Service[]> {
    return this.appointments.createService(actor, body);
  }

  @RequirePermission('organization.manage')
  @Put(':id')
  update(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Body(new ZodBody(serviceInputSchema)) body: ServiceInput): Promise<Service[]> {
    return this.appointments.updateService(actor, id, body);
  }
}

/** Citas de un cliente, para su ficha. */
@RequirePermission('appointments.manage')
@Controller('clients/:clientId/appointments')
export class ClientAppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Get()
  list(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Query(new ZodBody(appointmentListQuerySchema)) query: AppointmentListQuery,
  ): Promise<AppointmentPage> {
    return this.appointments.listForClient(actor, clientId, query);
  }
}

/** Citas del cliente en su portal. Siempre sobre el cliente de la sesión. */
@AllowKinds('client')
@Controller('portal/appointments')
export class PortalAppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Get()
  list(@CurrentActor() actor: Actor, @Query(new ZodBody(appointmentListQuerySchema)) query: AppointmentListQuery): Promise<AppointmentPage> {
    return this.appointments.listForPortal(actor, query);
  }

  @Get('options')
  options(@CurrentActor() actor: Actor): Promise<PortalAppointmentOptions> {
    return this.appointments.portalOptions(actor);
  }

  @Get('slots')
  slots(@CurrentActor() actor: Actor, @Query(new ZodBody(slotsQuerySchema)) query: SlotsQuery): Promise<SlotList> {
    return this.appointments.portalSlots(actor, query);
  }

  @Post()
  request(@CurrentActor() actor: Actor, @Body(new ZodBody(appointmentRequestSchema)) body: AppointmentRequest): Promise<Appointment> {
    return this.appointments.portalRequest(actor, body);
  }

  @Post(':id/cancel')
  cancel(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Body(new ZodBody(appointmentCancelSchema)) body: AppointmentCancel): Promise<Appointment> {
    return this.appointments.portalCancel(actor, id, body);
  }
}
