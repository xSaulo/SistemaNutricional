import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  addDaysIso,
  Agenda,
  AgendaOptions,
  AgendaProfessional,
  AgendaQuery,
  Appointment,
  AppointmentCancel,
  AppointmentCreate,
  AppointmentListQuery,
  AppointmentPage,
  AppointmentRequest,
  APPOINTMENT_RULES,
  AppointmentStatus,
  AppointmentStatusInput,
  AppointmentUpdate,
  Availability,
  AvailabilityInput,
  LunchBreak,
  availableSlots,
  bookingDuration,
  dateInZone,
  ERROR_CODES,
  formatAppointmentWhen,
  MemberSummary,
  PortalAppointmentOptions,
  Service,
  ServiceInput,
  SlotList,
  SlotsQuery,
  sentence,
  zonedDateTimeToUtc,
  organizationAccess,
  scheduleWindows,
} from '@sn/shared';
import { and, asc, desc, eq, gte, inArray, lt, ne, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { safeErrorSummary } from '../../common/http/db-errors';
import { DatabaseService } from '../../database/database.service';
import { ExportRow, forExport } from '../../database/export-rows';
import { appointments, membershipAvailability, membershipBookingSettings, services } from '../../database/schema';
import { ClientsService } from '../clients/clients.service';
import { TeamService } from '../iam/team.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OrganizationsService } from '../platform/organizations.service';

type AppointmentRow = typeof appointments.$inferSelect;
type ServiceRow = typeof services.$inferSelect;

const OPEN: AppointmentStatus[] = ['requested', 'confirmed'];
/** Organizaciones cuyos clientes reciben recordatorios. */
const BATCH = 200;
/** Clientes que piden citas y reciben sus avisos: activos y prospectos (la primera consulta). */
const CLIENT_CAN_BOOK = new Set(['active', 'prospect']);

const conflict = (message: string) => new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, message);
const invalid = (fields: Record<string, string>, message = 'Revisá los datos marcados.') =>
  new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, message, fields);
const notFound = () => ApiError.notFound('No encontramos esa cita.');
const hhmm = (t: string) => t.slice(0, 5);
/** Anticipación mínima cuando la persona no la definió (D152). */
const DEFAULT_NOTICE_MIN = APPOINTMENT_RULES.minNoticeHours * 60;
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fullName = (m: { firstName: string; lastName: string }) => `${m.firstName} ${m.lastName}`.trim();

const serviceDto = (s: ServiceRow): Service => ({
  id: s.id,
  name: s.name,
  description: s.description,
  specialtyCode: s.specialtyCode,
  durationMin: s.durationMin,
  price: s.price,
  currency: s.currency,
  isVisible: s.isVisible,
  sortOrder: s.sortOrder,
});

function encodeCursor(startsAt: Date, id: string): string {
  return Buffer.from(JSON.stringify([startsAt.toISOString(), id])).toString('base64url');
}

function decodeCursor(cursor: string): [string, string] | null {
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && typeof v[0] === 'string' && !Number.isNaN(Date.parse(v[0])) && typeof v[1] === 'string' && /^[0-9a-f-]{36}$/i.test(v[1])) {
      return [v[0], v[1]];
    }
  } catch {
    // cursor dañado
  }
  return null;
}

/**
 * Citas (D87 a D93): servicios, horario de atención de cada profesional y la
 * agenda. El equipo crea citas confirmadas; el cliente solicita desde el
 * portal en los espacios libres y el profesional confirma. La base impide dos
 * citas confirmadas que se traslapen para la misma persona.
 */
@Injectable()
export class AppointmentsService {
  private readonly logger = new Logger('Citas');

  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly team: TeamService,
    private readonly organizations: OrganizationsService,
    private readonly notifications: NotificationsService,
  ) {}

  private async timeZone(orgId: string): Promise<string> {
    const org = await this.organizations.getAccessInfo(orgId);
    return org?.timezone ?? 'America/Costa_Rica';
  }

  // ---------------------------------------------------------------------------
  // Quién atiende
  // ---------------------------------------------------------------------------

  /**
   * Profesionales de la organización: personas activas del equipo, menos el
   * rol de asistente (D92).
   */
  private async professionals(orgId: string): Promise<MemberSummary[]> {
    const members = await this.team.listMembers(orgId);
    return members.filter((m) => m.status === 'active' && m.role.key !== 'assistant');
  }

  /** Profesionales cuya agenda maneja el actor: todos con appointments.all, si no solo la propia. */
  private async managed(actor: Actor): Promise<MemberSummary[]> {
    const all = await this.professionals(actor.orgId);
    if (actor.permissions.has('appointments.all')) return all;
    return all.filter((m) => m.id === actor.membershipId);
  }

  private async assertManages(actor: Actor, membershipId: string): Promise<MemberSummary> {
    const member = (await this.managed(actor)).find((m) => m.id === membershipId);
    if (!member) {
      if (membershipId !== actor.membershipId && !actor.permissions.has('appointments.all')) {
        throw ApiError.forbidden('Solo podés manejar tu propia agenda.');
      }
      throw ApiError.notFound('No encontramos a esa persona del equipo, o no atiende citas.');
    }
    return member;
  }

  private async withAvailability(orgId: string, membershipIds: readonly string[]): Promise<Set<string>> {
    if (!membershipIds.length) return new Set();
    const rows = await this.db
      .tx()
      .selectDistinct({ membershipId: membershipAvailability.membershipId })
      .from(membershipAvailability)
      .where(and(eq(membershipAvailability.organizationId, orgId), inArray(membershipAvailability.membershipId, [...membershipIds])));
    return new Set(rows.map((r) => r.membershipId));
  }

  private async professionalDtos(orgId: string, members: readonly { membershipId: string; name: string; specialtyCode: string | null }[]): Promise<AgendaProfessional[]> {
    const withAvail = await this.withAvailability(
      orgId,
      members.map((m) => m.membershipId),
    );
    const settings = await this.bookingSettings(
      orgId,
      members.map((m) => m.membershipId),
    );
    return members.map((m) => ({
      ...m,
      hasAvailability: withAvail.has(m.membershipId),
      appointmentMinutes: settings.get(m.membershipId)?.appointmentMinutes ?? null,
      minNoticeMinutes: settings.get(m.membershipId)?.minNoticeMinutes ?? DEFAULT_NOTICE_MIN,
    }));
  }

  async options(actor: Actor): Promise<AgendaOptions> {
    const managed = await this.managed(actor);
    const professionals = await this.professionalDtos(
      actor.orgId,
      managed.map((m) => ({ membershipId: m.id, name: fullName(m), specialtyCode: m.specialtyCode })),
    );
    return {
      professionals,
      ownMembershipId: managed.some((m) => m.id === actor.membershipId) ? actor.membershipId : null,
      services: await this.listServices(actor.orgId, false),
      timezone: await this.timeZone(actor.orgId),
    };
  }

  // ---------------------------------------------------------------------------
  // Servicios
  // ---------------------------------------------------------------------------

  async listServices(orgId: string, onlyVisible: boolean): Promise<Service[]> {
    const rows = await this.db
      .tx()
      .select()
      .from(services)
      .where(and(eq(services.organizationId, orgId), onlyVisible ? eq(services.isVisible, true) : undefined))
      .orderBy(asc(services.sortOrder), asc(services.name));
    return rows.map(serviceDto);
  }

  private async serviceRow(orgId: string, id: string): Promise<ServiceRow | null> {
    const [row] = await this.db
      .tx()
      .select()
      .from(services)
      .where(and(eq(services.organizationId, orgId), eq(services.id, id)))
      .limit(1);
    return row ?? null;
  }

  async createService(actor: Actor, input: ServiceInput): Promise<Service[]> {
    const [count] = await this.db
      .tx()
      .select({ n: sql<number>`count(*)::int` })
      .from(services)
      .where(eq(services.organizationId, actor.orgId));
    if ((count?.n ?? 0) >= 50) throw conflict('Llegaste al máximo de 50 servicios. Ocultá o editá uno de los que ya tenés.');
    await this.db
      .tx()
      .insert(services)
      .values({ organizationId: actor.orgId, ...input, price: input.price === null ? null : input.price.toFixed(2) });
    return this.listServices(actor.orgId, false);
  }

  async updateService(actor: Actor, id: string, input: ServiceInput): Promise<Service[]> {
    const res = await this.db
      .tx()
      .update(services)
      .set({ ...input, price: input.price === null ? null : input.price.toFixed(2) })
      .where(and(eq(services.organizationId, actor.orgId), eq(services.id, id)))
      .returning({ id: services.id });
    if (!res.length) throw ApiError.notFound('No encontramos ese servicio.');
    return this.listServices(actor.orgId, false);
  }

  // ---------------------------------------------------------------------------
  // Horario de atención
  // ---------------------------------------------------------------------------

  private async windows(orgId: string, membershipId: string) {
    const rows = await this.db
      .tx()
      .select()
      .from(membershipAvailability)
      .where(and(eq(membershipAvailability.organizationId, orgId), eq(membershipAvailability.membershipId, membershipId)))
      .orderBy(asc(membershipAvailability.dayOfWeek), asc(membershipAvailability.startTime));
    return rows.map((r) => ({ dayOfWeek: r.dayOfWeek, startTime: hhmm(r.startTime), endTime: hhmm(r.endTime), slotMinutes: r.slotMinutes }));
  }

  /** Duración de cita y almuerzo de varias personas, en una consulta (D146). */
  private async bookingSettings(orgId: string, membershipIds: readonly string[]) {
    const out = new Map<string, { appointmentMinutes: number | null; lunch: LunchBreak | null; minNoticeMinutes: number }>();
    if (!membershipIds.length) return out;
    const rows = await this.db
      .tx()
      .select()
      .from(membershipBookingSettings)
      .where(and(eq(membershipBookingSettings.organizationId, orgId), inArray(membershipBookingSettings.membershipId, [...membershipIds])));
    for (const r of rows) {
      out.set(r.membershipId, {
        appointmentMinutes: r.appointmentMinutes,
        lunch: r.lunchStart && r.lunchEnd ? { startTime: hhmm(r.lunchStart), endTime: hhmm(r.lunchEnd) } : null,
        minNoticeMinutes: r.minNoticeMinutes ?? DEFAULT_NOTICE_MIN,
      });
    }
    return out;
  }

  /** Horario completo de una persona: días y horas, duración de cita y almuerzo. */
  private async schedule(orgId: string, membershipId: string) {
    const settings = (await this.bookingSettings(orgId, [membershipId])).get(membershipId);
    return {
      windows: await this.windows(orgId, membershipId),
      appointmentMinutes: settings?.appointmentMinutes ?? null,
      lunch: settings?.lunch ?? null,
      minNoticeMinutes: settings?.minNoticeMinutes ?? DEFAULT_NOTICE_MIN,
    };
  }

  async getAvailability(actor: Actor, membershipId: string): Promise<Availability> {
    await this.assertManages(actor, membershipId);
    return { membershipId, timezone: await this.timeZone(actor.orgId), ...(await this.schedule(actor.orgId, membershipId)) };
  }

  /**
   * Guarda el horario de una persona. Cada quien maneja el suyo; con
   * appointments.all (dueña y asistente) el de cualquiera del equipo (D146).
   */
  async setAvailability(actor: Actor, membershipId: string, input: AvailabilityInput): Promise<Availability> {
    await this.assertManages(actor, membershipId);
    const tx = this.db.tx();
    const current = (await this.bookingSettings(actor.orgId, [membershipId])).get(membershipId);
    const appointmentMinutes = input.appointmentMinutes === undefined ? (current?.appointmentMinutes ?? null) : input.appointmentMinutes;
    const lunch = input.lunch === undefined ? (current?.lunch ?? null) : input.lunch;
    const minNoticeMinutes = input.minNoticeMinutes ?? current?.minNoticeMinutes ?? DEFAULT_NOTICE_MIN;
    if (input.appointmentMinutes !== undefined || input.lunch !== undefined || input.minNoticeMinutes !== undefined) {
      const values = { appointmentMinutes, lunchStart: lunch?.startTime ?? null, lunchEnd: lunch?.endTime ?? null, minNoticeMinutes };
      await tx
        .insert(membershipBookingSettings)
        .values({ organizationId: actor.orgId, membershipId, ...values })
        .onConflictDoUpdate({
          target: [membershipBookingSettings.organizationId, membershipBookingSettings.membershipId],
          set: { ...values, updatedAt: new Date() },
        });
    }
    if (appointmentMinutes) {
      const short = input.windows.findIndex((w) => toMin(w.endTime) - toMin(w.startTime) < appointmentMinutes);
      if (short >= 0) throw invalid({ [`windows.${short}.endTime`]: `No alcanza para una cita de ${appointmentMinutes} minutos.` });
    }
    await tx
      .delete(membershipAvailability)
      .where(and(eq(membershipAvailability.organizationId, actor.orgId), eq(membershipAvailability.membershipId, membershipId)));
    if (input.windows.length) {
      await tx.insert(membershipAvailability).values(
        input.windows.map((w) => ({
          organizationId: actor.orgId,
          membershipId,
          ...w,
          // Con duración, las citas van una detrás de otra.
          slotMinutes: appointmentMinutes ?? w.slotMinutes,
        })),
      );
    }
    return this.getAvailability(actor, membershipId);
  }

  // ---------------------------------------------------------------------------
  // Lectura de citas
  // ---------------------------------------------------------------------------

  private async toDtos(orgId: string, rows: readonly AppointmentRow[]): Promise<Appointment[]> {
    if (!rows.length) return [];
    // En orden: todas usan la misma conexión de la transacción.
    const names = await this.clients.namesByClient(
      orgId,
      rows.map((r) => r.clientId),
    );
    const members = await this.team.listMembers(orgId);
    const serviceRows = await this.listServices(orgId, false);
    const memberNames = new Map(members.map((m) => [m.id, fullName(m)]));
    const staffUsers = new Set(members.map((m) => m.userId));
    const serviceNames = new Map(serviceRows.map((s) => [s.id, s.name]));
    return rows.map((r) => ({
      id: r.id,
      clientId: r.clientId,
      clientName: names.get(r.clientId) ?? 'Cliente',
      membershipId: r.membershipId,
      professionalName: memberNames.get(r.membershipId) ?? 'Profesional',
      serviceId: r.serviceId,
      serviceName: r.serviceId ? (serviceNames.get(r.serviceId) ?? null) : null,
      startsAt: r.startsAt.toISOString(),
      endsAt: r.endsAt.toISOString(),
      status: r.status,
      mode: r.mode,
      location: r.location,
      meetingUrl: r.meetingUrl,
      notes: r.notes,
      cancelledReason: r.cancelledReason,
      requestedByClient: r.createdBy !== null && !staffUsers.has(r.createdBy),
      createdAt: r.createdAt.toISOString(),
    }));
  }

  private async row(orgId: string, id: string): Promise<AppointmentRow> {
    const [row] = await this.db
      .tx()
      .select()
      .from(appointments)
      .where(and(eq(appointments.organizationId, orgId), eq(appointments.id, id)))
      .limit(1);
    if (!row) throw notFound();
    return row;
  }

  async agenda(actor: Actor, query: AgendaQuery): Promise<Agenda> {
    const managed = await this.managed(actor);
    const ids = query.membershipIds.length ? query.membershipIds : actor.membershipId ? [actor.membershipId] : [];
    const allowed = new Set(managed.map((m) => m.id));
    if (ids.some((id) => !allowed.has(id))) throw ApiError.forbidden('Solo podés ver tu propia agenda.');
    const tz = await this.timeZone(actor.orgId);
    const fromAt = zonedDateTimeToUtc(query.from, '00:00', tz);
    const toAt = zonedDateTimeToUtc(addDaysIso(query.to, 1), '00:00', tz);
    const rows = ids.length
      ? await this.db
          .tx()
          .select()
          .from(appointments)
          .where(
            and(
              eq(appointments.organizationId, actor.orgId),
              inArray(appointments.membershipId, ids),
              gte(appointments.startsAt, fromAt),
              lt(appointments.startsAt, toAt),
              ne(appointments.status, 'cancelled'),
            ),
          )
          .orderBy(asc(appointments.startsAt))
          .limit(1000)
      : [];
    return { from: query.from, to: query.to, timezone: tz, appointments: await this.toDtos(actor.orgId, rows) };
  }

  /** Solicitudes del portal que esperan confirmación, de las agendas que maneja el actor. */
  async requests(actor: Actor): Promise<Appointment[]> {
    const ids = (await this.managed(actor)).map((m) => m.id);
    if (!ids.length) return [];
    const rows = await this.db
      .tx()
      .select()
      .from(appointments)
      .where(
        and(
          eq(appointments.organizationId, actor.orgId),
          inArray(appointments.membershipId, ids),
          eq(appointments.status, 'requested'),
          gte(appointments.startsAt, new Date()),
        ),
      )
      .orderBy(asc(appointments.startsAt))
      .limit(100);
    return this.toDtos(actor.orgId, rows);
  }

  private async pageFor(orgId: string, clientId: string, query: AppointmentListQuery): Promise<AppointmentPage> {
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    if (query.cursor && !cursor) throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'La página pedida no es válida.');
    const now = new Date();
    const tx = this.db.tx();
    const upcoming = cursor
      ? []
      : await tx
          .select()
          .from(appointments)
          .where(
            and(
              eq(appointments.organizationId, orgId),
              eq(appointments.clientId, clientId),
              inArray(appointments.status, OPEN),
              // La que está en curso sigue arriba hasta que termina (D157).
              gte(appointments.endsAt, now),
            ),
          )
          .orderBy(asc(appointments.startsAt))
          .limit(50);
    const past = await tx
      .select()
      .from(appointments)
      .where(
        and(
          eq(appointments.organizationId, orgId),
          eq(appointments.clientId, clientId),
          sql`NOT (${appointments.status} IN ('requested', 'confirmed') AND ${appointments.endsAt} >= ${now})`,
          cursor ? sql`(${appointments.startsAt}, ${appointments.id}) < (${cursor[0]}::timestamptz, ${cursor[1]}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(appointments.startsAt), desc(appointments.id))
      .limit(query.limit + 1);
    const page = past.slice(0, query.limit);
    const last = page[page.length - 1];
    const dtos = await this.toDtos(orgId, [...upcoming, ...page]);
    return {
      upcoming: dtos.slice(0, upcoming.length),
      past: dtos.slice(upcoming.length),
      nextCursor: past.length > query.limit && last ? encodeCursor(last.startsAt, last.id) : null,
    };
  }

  async listForClient(actor: Actor, clientId: string, query: AppointmentListQuery): Promise<AppointmentPage> {
    await this.clients.assertAccess(actor, clientId);
    return this.pageFor(actor.orgId, clientId, query);
  }

  // ---------------------------------------------------------------------------
  // Cambios del equipo
  // ---------------------------------------------------------------------------

  /** Minutos de cita que definió la persona (D146), o null. */
  private async professionalMinutes(orgId: string, membershipId: string): Promise<number | null> {
    return (await this.bookingSettings(orgId, [membershipId])).get(membershipId)?.appointmentMinutes ?? null;
  }

  /** La que se escribió; si no, la de la persona que atiende; si no, la del servicio; si no, 60. */
  private async durationFor(orgId: string, membershipId: string, serviceId: string | null, explicit: number | null): Promise<number> {
    if (explicit) return explicit;
    const service = serviceId ? await this.serviceRow(orgId, serviceId) : null;
    return bookingDuration(await this.professionalMinutes(orgId, membershipId), service?.durationMin);
  }

  private async assertService(orgId: string, serviceId: string | null): Promise<void> {
    if (serviceId && !(await this.serviceRow(orgId, serviceId))) throw invalid({ serviceId: 'Ese servicio no existe.' });
  }

  async create(actor: Actor, input: AppointmentCreate): Promise<Appointment> {
    await this.clients.assertAccess(actor, input.clientId, { writable: true });
    const member = await this.assertManages(actor, input.membershipId);
    await this.assertService(actor.orgId, input.serviceId);
    const startsAt = new Date(input.startsAt);
    const duration = await this.durationFor(actor.orgId, input.membershipId, input.serviceId, input.durationMin);
    const [row] = await this.db
      .tx()
      .insert(appointments)
      .values({
        organizationId: actor.orgId,
        clientId: input.clientId,
        membershipId: input.membershipId,
        serviceId: input.serviceId,
        startsAt,
        endsAt: new Date(startsAt.getTime() + duration * 60_000),
        status: 'confirmed',
        mode: input.mode,
        location: input.location,
        meetingUrl: input.mode === 'online' ? input.meetingUrl : null,
        notes: input.notes,
        createdBy: actor.userId,
      })
      .returning();
    if (startsAt.getTime() > Date.now()) {
      await this.notifyClient(actor.orgId, row!, 'Tenés una cita', sentence(`Con ${fullName(member)} el ${await this.when(actor.orgId, row!.startsAt)}`));
    }
    return (await this.toDtos(actor.orgId, [row!]))[0]!;
  }

  /** La cita, si el actor maneja la agenda de quien atiende. */
  private async managedRow(actor: Actor, id: string): Promise<AppointmentRow> {
    const row = await this.row(actor.orgId, id);
    const managed = await this.managed(actor);
    if (!managed.some((m) => m.id === row.membershipId)) {
      // Sin acceso al cliente no se distingue de una cita que no existe.
      await this.clients.assertAccess(actor, row.clientId).catch(() => {
        throw notFound();
      });
      throw ApiError.forbidden('Esa cita es de la agenda de otra persona.');
    }
    return row;
  }

  async update(actor: Actor, id: string, input: AppointmentUpdate): Promise<Appointment> {
    const row = await this.managedRow(actor, id);
    if (!OPEN.includes(row.status)) throw conflict('Solo se cambian las citas por confirmar o confirmadas.');
    const membershipId = input.membershipId ?? row.membershipId;
    const member = await this.assertManages(actor, membershipId);
    const serviceId = input.serviceId === undefined ? row.serviceId : input.serviceId;
    await this.assertService(actor.orgId, serviceId);
    const startsAt = input.startsAt ? new Date(input.startsAt) : row.startsAt;
    const currentDuration = Math.round((row.endsAt.getTime() - row.startsAt.getTime()) / 60_000);
    const duration =
      input.durationMin ?? (input.serviceId !== undefined && input.serviceId !== row.serviceId ? await this.durationFor(actor.orgId, membershipId, serviceId, null) : currentDuration);
    const endsAt = new Date(startsAt.getTime() + duration * 60_000);
    const mode = input.mode ?? row.mode;
    const moved = startsAt.getTime() !== row.startsAt.getTime() || endsAt.getTime() !== row.endsAt.getTime() || membershipId !== row.membershipId;
    const [updated] = await this.db
      .tx()
      .update(appointments)
      .set({
        membershipId,
        serviceId,
        startsAt,
        endsAt,
        mode,
        location: input.location === undefined ? row.location : input.location,
        meetingUrl: mode === 'online' ? (input.meetingUrl === undefined ? row.meetingUrl : input.meetingUrl) : null,
        notes: input.notes === undefined ? row.notes : input.notes,
        ...(moved ? { remindedAt: null } : {}),
      })
      .where(and(eq(appointments.organizationId, actor.orgId), eq(appointments.id, id)))
      .returning();
    if (moved && updated!.status === 'confirmed' && startsAt.getTime() > Date.now()) {
      await this.notifyClient(actor.orgId, updated!, 'Tu cita cambió', sentence(`Ahora es con ${fullName(member)} el ${await this.when(actor.orgId, startsAt)}`));
    }
    return (await this.toDtos(actor.orgId, [updated!]))[0]!;
  }

  async setStatus(actor: Actor, id: string, input: AppointmentStatusInput): Promise<Appointment> {
    const row = await this.managedRow(actor, id);
    const now = Date.now();
    let next: AppointmentStatus;
    switch (input.action) {
      case 'confirm':
        if (row.status !== 'requested') throw conflict('Solo se confirman las citas por confirmar.');
        if (row.startsAt.getTime() <= now) throw conflict('Esa hora ya pasó. Cambiá la hora antes de confirmarla.');
        next = 'confirmed';
        break;
      case 'cancel':
        if (!OPEN.includes(row.status)) throw conflict('Esa cita ya no está abierta.');
        next = 'cancelled';
        break;
      case 'complete':
      case 'no_show':
        if (!['confirmed', 'completed', 'no_show'].includes(row.status)) throw conflict('Solo se marca una cita confirmada.');
        if (row.startsAt.getTime() > now) throw conflict('La cita todavía no ha empezado.');
        next = input.action === 'complete' ? 'completed' : 'no_show';
        break;
    }
    const [updated] = await this.db
      .tx()
      .update(appointments)
      .set({
        status: next,
        ...(next === 'cancelled' ? { cancelledReason: input.reason, cancelledBy: actor.userId } : {}),
      })
      .where(and(eq(appointments.organizationId, actor.orgId), eq(appointments.id, id)))
      .returning();
    const when = await this.when(actor.orgId, row.startsAt);
    if (input.action === 'confirm') {
      await this.notifyClient(actor.orgId, updated!, 'Tu cita quedó confirmada', sentence(`El ${when}`));
    } else if (input.action === 'cancel' && row.startsAt.getTime() > now) {
      const title = row.status === 'requested' ? 'No se pudo confirmar tu cita' : 'Se canceló tu cita';
      const reason = input.reason ? ` Motivo: ${input.reason}` : '';
      await this.notifyClient(actor.orgId, updated!, title, `${sentence(`La del ${when}`)}${reason} Podés pedir otra en el portal.`);
    }
    return (await this.toDtos(actor.orgId, [updated!]))[0]!;
  }

  /**
   * Consulta desde la cita (D157): la cita tiene que ser del cliente y de una
   * agenda que maneja quien la inicia. Queda atendida y se devuelve, para que la
   * consulta lleve su profesional, hora y duración.
   */
  async attendForConsultation(actor: Actor, clientId: string, appointmentId: string): Promise<{ membershipId: string; startsAt: Date; endsAt: Date }> {
    const row = await this.managedRow(actor, appointmentId);
    if (row.clientId !== clientId) throw notFound();
    if (row.status === 'cancelled' || row.status === 'no_show') throw conflict('Esa cita está cancelada o marcada como que no se presentó.');
    if (row.status !== 'completed') {
      await this.db
        .tx()
        .update(appointments)
        .set({ status: 'completed' })
        .where(and(eq(appointments.organizationId, actor.orgId), eq(appointments.id, appointmentId)));
    }
    return { membershipId: row.membershipId, startsAt: row.startsAt, endsAt: row.endsAt };
  }

  // ---------------------------------------------------------------------------
  // Portal del cliente
  // ---------------------------------------------------------------------------

  private portalClientId(actor: Actor): string {
    if (actor.kind !== 'client' || !actor.clientId) throw ApiError.forbidden();
    return actor.clientId;
  }

  async listForPortal(actor: Actor, query: AppointmentListQuery): Promise<AppointmentPage> {
    return this.pageFor(actor.orgId, this.portalClientId(actor), query);
  }

  /** Profesionales del cliente (su equipo de atención) que atienden citas. */
  private async portalProfessionals(orgId: string, clientId: string): Promise<AgendaProfessional[]> {
    const care = await this.clients.careTeam(orgId, clientId);
    const pros = await this.professionals(orgId);
    const active = new Set(pros.map((p) => p.id));
    const seen = new Set<string>();
    const members = care
      .filter((m) => active.has(m.membershipId) && !seen.has(m.membershipId) && seen.add(m.membershipId))
      .map((m) => ({ membershipId: m.membershipId, name: fullName(m), specialtyCode: m.specialtyCode }));
    return this.professionalDtos(orgId, members);
  }

  private async openCount(orgId: string, clientId: string): Promise<number> {
    const [row] = await this.db
      .tx()
      .select({ n: sql<number>`count(*)::int` })
      .from(appointments)
      .where(
        and(
          eq(appointments.organizationId, orgId),
          eq(appointments.clientId, clientId),
          inArray(appointments.status, OPEN),
          gte(appointments.startsAt, new Date()),
        ),
      );
    return row?.n ?? 0;
  }

  async portalOptions(actor: Actor): Promise<PortalAppointmentOptions> {
    const clientId = this.portalClientId(actor);
    return {
      professionals: await this.portalProfessionals(actor.orgId, clientId),
      services: await this.listServices(actor.orgId, true),
      timezone: await this.timeZone(actor.orgId),
      rules: APPOINTMENT_RULES,
      canRequest: (await this.openCount(actor.orgId, clientId)) < APPOINTMENT_RULES.maxOpenPerClient,
    };
  }

  private async portalProfessional(orgId: string, clientId: string, membershipId: string): Promise<AgendaProfessional> {
    const pro = (await this.portalProfessionals(orgId, clientId)).find((p) => p.membershipId === membershipId);
    if (!pro) throw invalid({ membershipId: 'Elegí a alguien de tu equipo de atención.' });
    return pro;
  }

  /** Con duración propia de la persona (D146), esa manda; si no, la del servicio o 60. */
  private async portalDuration(orgId: string, membershipId: string, serviceId: string | null | undefined): Promise<number> {
    let serviceMinutes: number | null = null;
    if (serviceId) {
      const service = await this.serviceRow(orgId, serviceId);
      if (!service || !service.isVisible) throw invalid({ serviceId: 'Ese servicio no está disponible.' });
      serviceMinutes = service.durationMin;
    }
    return bookingDuration(await this.professionalMinutes(orgId, membershipId), serviceMinutes);
  }

  private async slots(orgId: string, membershipId: string, from: string, to: string, durationMin: number, now: Date, noticeOverrideHours?: number) {
    const tz = await this.timeZone(orgId);
    const fromAt = zonedDateTimeToUtc(from, '00:00', tz);
    const toAt = zonedDateTimeToUtc(addDaysIso(to, 1), '00:00', tz);
    const busy = await this.db.tx().execute<{ starts_at: string; ends_at: string }>(sql`
      SELECT starts_at, ends_at FROM app.professional_busy(${membershipId}::uuid, ${fromAt}::timestamptz, ${toAt}::timestamptz)`);
    const schedule = await this.schedule(orgId, membershipId);
    const list = availableSlots({
      windows: scheduleWindows(schedule),
      busy: busy.rows.map((b) => ({ startsAt: new Date(b.starts_at), endsAt: new Date(b.ends_at) })),
      from,
      to,
      durationMin,
      timeZone: tz,
      now,
      // El equipo agenda sin la anticipación que pide cada profesional al portal.
      minNoticeHours: noticeOverrideHours ?? schedule.minNoticeMinutes / 60,
      maxDaysAhead: APPOINTMENT_RULES.maxDaysAhead,
    });
    return { tz, list };
  }

  /**
   * Espacios libres para el equipo (D154): mismo horario y horas ocupadas que
   * en el portal, sin la anticipación mínima del cliente (solo lo que no pasó).
   */
  async teamSlots(actor: Actor, query: SlotsQuery): Promise<SlotList> {
    await this.assertManages(actor, query.membershipId);
    await this.assertService(actor.orgId, query.serviceId ?? null);
    const durationMin = await this.durationFor(actor.orgId, query.membershipId, query.serviceId ?? null, null);
    const { tz, list } = await this.slots(actor.orgId, query.membershipId, query.from, query.to, durationMin, new Date(), 0);
    return {
      timezone: tz,
      durationMin,
      slots: list.map((s) => ({ startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString() })),
    };
  }

  async portalSlots(actor: Actor, query: SlotsQuery): Promise<SlotList> {
    const clientId = this.portalClientId(actor);
    await this.portalProfessional(actor.orgId, clientId, query.membershipId);
    const durationMin = await this.portalDuration(actor.orgId, query.membershipId, query.serviceId);
    const { tz, list } = await this.slots(actor.orgId, query.membershipId, query.from, query.to, durationMin, new Date());
    return {
      timezone: tz,
      durationMin,
      slots: list.map((s) => ({ startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString() })),
    };
  }

  async portalRequest(actor: Actor, input: AppointmentRequest): Promise<Appointment> {
    const clientId = this.portalClientId(actor);
    const target = (await this.clients.portalTargets(actor.orgId, [clientId])).get(clientId);
    if (!target || !CLIENT_CAN_BOOK.has(target.status)) throw conflict('Tu cuenta no está activa para pedir citas. Escribile a tu profesional.');
    await this.portalProfessional(actor.orgId, clientId, input.membershipId);
    // Candados hasta el final de la transacción (siempre en este orden): dos pedidos
    // seguidos del mismo cliente no pasan el tope y dos clientes no toman el mismo espacio.
    const requestedDay = dateInZone(await this.timeZone(actor.orgId), new Date(input.startsAt));
    await this.db.tx().execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`appointment-request:${clientId}`}))`);
    await this.db.tx().execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`appointment-day:${input.membershipId}:${requestedDay}`}))`);
    if ((await this.openCount(actor.orgId, clientId)) >= APPOINTMENT_RULES.maxOpenPerClient) {
      throw conflict(`Ya tenés ${APPOINTMENT_RULES.maxOpenPerClient} citas pendientes. Esperá a que pase una o cancelá alguna para pedir otra.`);
    }
    const durationMin = await this.portalDuration(actor.orgId, input.membershipId, input.serviceId);
    const startsAt = new Date(input.startsAt);
    const tz = await this.timeZone(actor.orgId);
    const day = dateInZone(tz, startsAt);
    const { list } = await this.slots(actor.orgId, input.membershipId, day, day, durationMin, new Date());
    if (!list.some((s) => s.startsAt.getTime() === startsAt.getTime())) {
      throw conflict('Ese espacio ya no está libre. Elegí otro.');
    }
    const [row] = await this.db
      .tx()
      .insert(appointments)
      .values({
        organizationId: actor.orgId,
        clientId,
        membershipId: input.membershipId,
        serviceId: input.serviceId,
        startsAt,
        endsAt: new Date(startsAt.getTime() + durationMin * 60_000),
        status: 'requested',
        mode: input.mode,
        notes: input.notes,
        createdBy: actor.userId,
      })
      .returning();
    await this.notifyProfessional(
      actor.orgId,
      input.membershipId,
      row!,
      'Nueva solicitud de cita',
      `${sentence(`${target.name} pidió una cita para el ${formatAppointmentWhen(startsAt, tz)}`)} Confirmala en tu agenda.`,
    );
    return (await this.toDtos(actor.orgId, [row!]))[0]!;
  }

  async portalCancel(actor: Actor, id: string, input: AppointmentCancel): Promise<Appointment> {
    const clientId = this.portalClientId(actor);
    const row = await this.row(actor.orgId, id);
    if (row.clientId !== clientId) throw notFound();
    if (!OPEN.includes(row.status)) throw conflict('Esa cita ya no está abierta.');
    const limit = row.startsAt.getTime() - APPOINTMENT_RULES.clientCancelHours * 3_600_000;
    if (row.status === 'confirmed' && Date.now() > limit) {
      throw conflict(`Faltan menos de ${APPOINTMENT_RULES.clientCancelHours} horas. Para cancelarla, escribile a tu profesional.`);
    }
    const [updated] = await this.db
      .tx()
      .update(appointments)
      .set({ status: 'cancelled', cancelledReason: input.reason, cancelledBy: actor.userId })
      .where(and(eq(appointments.organizationId, actor.orgId), eq(appointments.id, id)))
      .returning();
    const name = (await this.clients.portalTargets(actor.orgId, [clientId])).get(clientId)?.name ?? 'Un cliente';
    const reason = input.reason ? ` Motivo: ${input.reason}` : '';
    await this.notifyProfessional(
      actor.orgId,
      row.membershipId,
      updated!,
      'Se canceló una cita',
      `${sentence(`${name} canceló la cita del ${await this.when(actor.orgId, row.startsAt)}`)}${reason}`,
    );
    return (await this.toDtos(actor.orgId, [updated!]))[0]!;
  }

  // ---------------------------------------------------------------------------
  // Avisos
  // ---------------------------------------------------------------------------

  private async when(orgId: string, at: Date): Promise<string> {
    return formatAppointmentWhen(at, await this.timeZone(orgId));
  }

  private async notifyClient(orgId: string, row: AppointmentRow, title: string, body: string): Promise<void> {
    const target = (await this.clients.portalTargets(orgId, [row.clientId])).get(row.clientId);
    if (!target?.userId || !CLIENT_CAN_BOOK.has(target.status)) return;
    await this.notifications.notify({ orgId, userId: target.userId, clientId: row.clientId, category: 'appointments', title, body, url: '/portal/citas' });
  }

  private async notifyProfessional(orgId: string, membershipId: string, row: AppointmentRow, title: string, body: string): Promise<void> {
    const member = (await this.team.listMembers(orgId)).find((m) => m.id === membershipId);
    if (!member || member.status !== 'active') return;
    await this.notifications.notify({ orgId, userId: member.userId, clientId: row.clientId, category: 'appointments', title, body, url: '/app/agenda' });
  }

  /**
   * Trabajador (D91): recordatorio al cliente un día antes de cada cita
   * confirmada. Se marca aunque no se mande (sin portal o la organización
   * suspendida), para no volver a revisarla.
   */
  /** Exportación (módulo privacy): las citas del cliente con el nombre del servicio. */
  async exportData(orgId: string, clientId: string): Promise<ExportRow[]> {
    const rows = await this.db
      .tx()
      .select({ appointment: appointments, serviceName: services.name })
      .from(appointments)
      .leftJoin(services, and(eq(services.organizationId, appointments.organizationId), eq(services.id, appointments.serviceId)))
      .where(and(eq(appointments.organizationId, orgId), eq(appointments.clientId, clientId)))
      .orderBy(asc(appointments.startsAt));
    return forExport(rows.map((r) => ({ ...r.appointment, serviceName: r.serviceName })));
  }

  async remindDue(now: Date = new Date()): Promise<number> {
    let sent = 0;
    const horizon = new Date(now.getTime() + APPOINTMENT_RULES.reminderHours * 3_600_000);
    for (;;) {
      const { count, done } = await this.db.asSystem(async (tx) => {
        const res = await tx.execute<{ organization_id: string; id: string }>(sql`
          SELECT organization_id, id FROM ${appointments}
           WHERE status = 'confirmed' AND reminded_at IS NULL AND starts_at <= ${horizon}
           ORDER BY starts_at
           LIMIT ${BATCH}
           FOR UPDATE SKIP LOCKED`);
        if (!res.rows.length) return { count: 0, done: 0 };
        const rows = await tx
          .select()
          .from(appointments)
          .where(sql`(${appointments.organizationId}, ${appointments.id}) IN (${sql.join(
            res.rows.map((r) => sql`(${r.organization_id}::uuid, ${r.id}::uuid)`),
            sql`, `,
          )})`);
        let done = 0;
        const byOrg = new Map<string, AppointmentRow[]>();
        for (const r of rows) byOrg.set(r.organizationId, [...(byOrg.get(r.organizationId) ?? []), r]);
        for (const [orgId, orgRows] of byOrg) {
          const org = await this.organizations.getAccessInfo(orgId);
          const tz = org?.timezone ?? 'America/Costa_Rica';
          const orgOk = !!org && organizationAccess(org.status) === 'ok';
          const members = new Map((await this.team.listMembers(orgId)).map((m) => [m.id, fullName(m)]));
          const targets = await this.clients.portalTargets(
            orgId,
            orgRows.map((r) => r.clientId),
          );
          for (const r of orgRows) {
            const target = targets.get(r.clientId);
            if (orgOk && r.startsAt.getTime() > now.getTime() && target?.userId && CLIENT_CAN_BOOK.has(target.status)) {
              const where = r.mode === 'online' ? ' en línea' : r.location ? ` en ${r.location}` : '';
              // En su savepoint: una cita que falla queda marcada igual y no traba el lote.
              try {
                const ok = await this.db.savepoint(() =>
                  this.notifications.notify({
                    orgId,
                    userId: target.userId!,
                    clientId: r.clientId,
                    category: 'appointments',
                    title: 'Tu cita es pronto',
                    body: sentence(`Con ${members.get(r.membershipId) ?? 'tu profesional'} el ${formatAppointmentWhen(r.startsAt, tz)}${where}`),
                    url: '/portal/citas',
                    dedupeKey: `appointment:${r.id}:${r.startsAt.toISOString()}`,
                  }),
                );
                if (ok) done++;
              } catch (err) {
                this.logger.error(`No se pudo recordar una cita: ${safeErrorSummary(err)}`);
              }
            }
            await tx
              .update(appointments)
              .set({ remindedAt: now })
              .where(and(eq(appointments.organizationId, orgId), eq(appointments.id, r.id)));
          }
        }
        return { count: rows.length, done };
      });
      sent += done;
      if (count < BATCH) return sent;
    }
  }

  /**
   * Arranque (D144): la próxima cita pedida o confirmada de cada cliente.
   * Uso interno: quien llama ya verificó el acceso.
   */
  async nextByClient(
    orgId: string,
    clientIds: readonly string[],
    now: Date = new Date(),
  ): Promise<Map<string, { startsAt: string; status: 'requested' | 'confirmed' }>> {
    const out = new Map<string, { startsAt: string; status: 'requested' | 'confirmed' }>();
    if (!clientIds.length) return out;
    const rows = await this.db
      .tx()
      .selectDistinctOn([appointments.clientId], { clientId: appointments.clientId, startsAt: appointments.startsAt, status: appointments.status })
      .from(appointments)
      .where(
        and(
          eq(appointments.organizationId, orgId),
          inArray(appointments.clientId, [...clientIds]),
          inArray(appointments.status, ['requested', 'confirmed']),
          // La que está en curso todavía cuenta, como en «Próximas» (D157).
          gte(appointments.endsAt, now),
        ),
      )
      .orderBy(appointments.clientId, asc(appointments.startsAt));
    for (const r of rows) out.set(r.clientId, { startsAt: r.startsAt.toISOString(), status: r.status as 'requested' | 'confirmed' });
    return out;
  }
}
