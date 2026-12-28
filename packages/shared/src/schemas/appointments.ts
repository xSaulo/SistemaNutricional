import { z } from 'zod';
import { isRealDate } from '../dates';

/**
 * Citas (D87 a D93): servicios de la organización, horario de atención de
 * cada profesional y la agenda. El equipo crea citas confirmadas; el cliente
 * las solicita desde el portal en los espacios libres y el profesional las
 * confirma.
 */

export const APPOINTMENT_STATUSES = ['requested', 'confirmed', 'cancelled', 'completed', 'no_show'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  requested: 'Por confirmar',
  confirmed: 'Confirmada',
  cancelled: 'Cancelada',
  completed: 'Atendida',
  no_show: 'No se presentó',
};

export const APPOINTMENT_MODES = ['in_person', 'online'] as const;
export type AppointmentMode = (typeof APPOINTMENT_MODES)[number];

export const APPOINTMENT_MODE_LABELS: Record<AppointmentMode, string> = {
  in_person: 'Presencial',
  online: 'En línea',
};

/** Reglas del portal (D89) y del recordatorio (D91). */
export const APPOINTMENT_RULES = {
  /**
   * Anticipación mínima por defecto: 0 = se ofrece todo espacio que aún no
   * empieza, también los de hoy (D150). Cada profesional puede pedir más.
   */
  minNoticeHours: 0,
  /** …y hasta esta cantidad de días adelante. */
  maxDaysAhead: 30,
  /** El cliente cancela desde el portal hasta esta cantidad de horas antes. */
  clientCancelHours: 24,
  /** Citas futuras abiertas (por confirmar o confirmadas) que puede tener un cliente. */
  maxOpenPerClient: 3,
  /** El recordatorio sale esta cantidad de horas antes. */
  reminderHours: 24,
  /** Duración cuando el servicio no la dice. */
  defaultDurationMin: 60,
} as const;

/** Días de la semana de la disponibilidad: 1 = lunes … 7 = domingo. */
export const WEEKDAY_LABELS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'] as const;

const hhmm = (message = 'Escribí la hora como 08:00.') =>
  z
    .string({ error: message })
    .trim()
    .refine((v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v), { error: message });

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

const isoDate = () =>
  z
    .string({ error: 'Elegí una fecha.' })
    .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && isRealDate(v), { error: 'Elegí una fecha válida.' });

const isoInstant = () =>
  z
    .string({ error: 'Elegí la fecha y la hora.' })
    .refine((v) => !Number.isNaN(Date.parse(v)) && /T\d{2}:\d{2}/.test(v), { error: 'Elegí la fecha y la hora.' });

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: 'Es demasiado largo.' })
    .nullish()
    .transform((v) => (v ? v : null));

const minutes = (min: number, max: number) =>
  z
    .number({ error: 'Escribí los minutos.' })
    .int({ error: 'Escribí minutos enteros.' })
    .min(min, { error: `Mínimo ${min} minutos.` })
    .max(max, { error: `Máximo ${max} minutos.` });

const meetingUrl = () =>
  z
    .string()
    .trim()
    .max(500, { error: 'Es demasiado largo.' })
    .refine((v) => v === '' || /^https:\/\/\S+$/.test(v), { error: 'Escribí un enlace que empiece con https://' })
    .nullish()
    .transform((v) => (v ? v : null));

// -----------------------------------------------------------------------------
// Servicios
// -----------------------------------------------------------------------------

export interface Service {
  id: string;
  name: string;
  description: string | null;
  specialtyCode: string | null;
  durationMin: number | null;
  price: string | null;
  currency: string | null;
  isVisible: boolean;
  sortOrder: number;
}

export const serviceInputSchema = z.object({
  name: z.string({ error: 'Escribí el nombre.' }).trim().min(1, { error: 'Escribí el nombre.' }).max(120, { error: 'Es demasiado largo.' }),
  description: optionalText(1000),
  specialtyCode: z.string().trim().max(40).nullish().transform((v) => (v ? v : null)),
  durationMin: minutes(10, 480).nullish().transform((v) => v ?? null),
  price: z
    .number({ error: 'Escribí el precio.' })
    .min(0, { error: 'No puede ser negativo.' })
    .max(9_999_999_999, { error: 'Es demasiado alto.' })
    .nullish()
    .transform((v) => (v === null || v === undefined ? null : Math.round(v * 100) / 100)),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === '' || /^[A-Z]{3}$/.test(v), { error: 'Usá el código de 3 letras, como CRC o USD.' })
    .nullish()
    .transform((v) => (v ? v : null)),
  isVisible: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(999).default(0),
});
export type ServiceInput = z.infer<typeof serviceInputSchema>;

// -----------------------------------------------------------------------------
// Horario de atención
// -----------------------------------------------------------------------------

export interface AvailabilityWindow {
  /** 1 = lunes … 7 = domingo. */
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  slotMinutes: number;
}

export interface LunchBreak {
  startTime: string;
  endTime: string;
}

/** Anticipación mínima que se puede pedir, en minutos (D150): 0 = sin anticipación. */
export const BOOKING_NOTICE_OPTIONS = [0, 30, 60, 120, 240, 1440] as const;

/** Duraciones que se ofrecen en la pantalla del horario (D146). */
export const APPOINTMENT_LENGTHS = [15, 20, 30, 45, 60, 75, 90, 120] as const;

export interface Availability {
  membershipId: string;
  timezone: string;
  windows: AvailabilityWindow[];
  /** Cuánto dura cada cita con esta persona (D146); null = lo que diga el servicio, o 60. */
  appointmentMinutes: number | null;
  /** Hora de almuerzo, igual todos los días que atiende; en ella no hay citas. */
  lunch: LunchBreak | null;
  /** Con cuántos minutos de anticipación se puede pedir una cita (D150); 0 = hasta que empiece. */
  minNoticeMinutes: number;
}

const lunchSchema = z
  .object({ startTime: hhmm(), endTime: hhmm() })
  .refine((l) => l.endTime > l.startTime, { error: 'El almuerzo tiene que terminar después de empezar.', path: ['endTime'] });

export const availabilityInputSchema = z
  .object({
    /** Sin enviarlo, queda como estaba. */
    appointmentMinutes: minutes(10, 240).nullish(),
    /** Sin enviarlo, queda como estaba; null lo quita. */
    lunch: lunchSchema.nullish(),
    /** Sin enviarlo, queda como estaba. */
    minNoticeMinutes: z.number().int().min(0, { error: 'No puede ser negativo.' }).max(10_080, { error: 'Máximo una semana.' }).optional(),
    windows: z
      .array(
        z
          .object({
            dayOfWeek: z.number().int().min(1).max(7),
            startTime: hhmm(),
            endTime: hhmm(),
            slotMinutes: minutes(10, 240).default(30),
          })
          .refine((w) => w.endTime > w.startTime, { error: 'La hora de salida tiene que ser después de la de entrada.', path: ['endTime'] }),
      )
      .max(42, { error: 'Son demasiados horarios.' }),
  })
  .superRefine((v, ctx) => {
    // Dos horarios del mismo día no se traslapan.
    v.windows.forEach((w, i) => {
      const clash = v.windows.findIndex((o, j) => j < i && o.dayOfWeek === w.dayOfWeek && o.startTime < w.endTime && w.startTime < o.endTime);
      if (clash >= 0) ctx.addIssue({ code: 'custom', message: 'Se traslapa con otro horario del mismo día.', path: ['windows', i, 'startTime'] });
      // Con la duración definida, cada horario tiene que alcanzar para una cita.
      const length = toMin(w.endTime) - toMin(w.startTime);
      if (v.appointmentMinutes && length < v.appointmentMinutes) {
        ctx.addIssue({ code: 'custom', message: `No alcanza para una cita de ${v.appointmentMinutes} minutos.`, path: ['windows', i, 'endTime'] });
      }
    });
  });
export type AvailabilityInput = z.infer<typeof availabilityInputSchema>;

// -----------------------------------------------------------------------------
// Citas
// -----------------------------------------------------------------------------

export interface Appointment {
  id: string;
  clientId: string;
  clientName: string;
  membershipId: string;
  professionalName: string;
  serviceId: string | null;
  serviceName: string | null;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  mode: AppointmentMode;
  location: string | null;
  meetingUrl: string | null;
  notes: string | null;
  cancelledReason: string | null;
  /** La pidió el cliente desde el portal. */
  requestedByClient: boolean;
  createdAt: string;
}

/** Una persona del equipo con la que se pueden agendar citas. */
export interface AgendaProfessional {
  membershipId: string;
  name: string;
  specialtyCode: string | null;
  /** Tiene horario de atención (sin horario, el portal no ofrece espacios). */
  hasAvailability: boolean;
  /** Cuánto dura cada cita con esta persona (D146), si lo definió. */
  appointmentMinutes: number | null;
  /** Anticipación mínima para pedirle una cita, en minutos (D150). */
  minNoticeMinutes: number;
}

export interface AgendaOptions {
  /** Profesionales cuya agenda puede ver y manejar quien pregunta. */
  professionals: AgendaProfessional[];
  /** La persona de la sesión, si atiende. */
  ownMembershipId: string | null;
  services: Service[];
  timezone: string;
}

export const agendaQuerySchema = z
  .object({
    from: isoDate(),
    to: isoDate(),
    /** Uno o varios separados por coma; sin él, la agenda propia. */
    membershipIds: z
      .string()
      .max(2000)
      .optional()
      .transform((v) => (v ? v.split(',').filter(Boolean) : []))
      .refine((ids) => ids.length <= 30 && ids.every((id) => /^[0-9a-f-]{36}$/i.test(id)), { error: 'La lista de profesionales no es válida.' }),
  })
  .refine((v) => v.from <= v.to, { error: 'La fecha final es antes de la inicial.', path: ['to'] })
  .refine((v) => Date.parse(v.to) - Date.parse(v.from) <= 41 * 86_400_000, { error: 'Elegí un rango de hasta 6 semanas.', path: ['to'] });
export type AgendaQuery = z.infer<typeof agendaQuerySchema>;

export interface Agenda {
  from: string;
  to: string;
  timezone: string;
  appointments: Appointment[];
}

export const appointmentCreateSchema = z.object({
  clientId: z.uuid({ error: 'Elegí a la persona.' }),
  membershipId: z.uuid({ error: 'Elegí con quién es la cita.' }),
  serviceId: z.uuid().nullish().transform((v) => v ?? null),
  startsAt: isoInstant(),
  durationMin: minutes(10, 480).nullish().transform((v) => v ?? null),
  mode: z.enum(APPOINTMENT_MODES).default('in_person'),
  location: optionalText(200),
  meetingUrl: meetingUrl(),
  notes: optionalText(1000),
});
export type AppointmentCreate = z.infer<typeof appointmentCreateSchema>;

/** Cambiar la hora, la persona que atiende u otros datos de una cita abierta. */
export const appointmentUpdateSchema = z
  .object({
    membershipId: z.uuid(),
    serviceId: z.uuid().nullable(),
    startsAt: isoInstant(),
    durationMin: minutes(10, 480),
    mode: z.enum(APPOINTMENT_MODES),
    location: optionalText(200),
    meetingUrl: meetingUrl(),
    notes: optionalText(1000),
  })
  .partial();
export type AppointmentUpdate = z.infer<typeof appointmentUpdateSchema>;

export const APPOINTMENT_ACTIONS = ['confirm', 'cancel', 'complete', 'no_show'] as const;
export type AppointmentAction = (typeof APPOINTMENT_ACTIONS)[number];

export const appointmentStatusSchema = z.object({
  action: z.enum(APPOINTMENT_ACTIONS),
  reason: optionalText(300),
});
export type AppointmentStatusInput = z.infer<typeof appointmentStatusSchema>;

export const appointmentListQuerySchema = z.object({
  /** Cursor de la página anterior (nextCursor). */
  cursor: z.string().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type AppointmentListQuery = z.infer<typeof appointmentListQuerySchema>;

export interface AppointmentPage {
  /** Citas que vienen (por confirmar y confirmadas), de la más próxima a la más lejana. Solo en la primera página. */
  upcoming: Appointment[];
  /** Las demás, de la más reciente a la más vieja. */
  past: Appointment[];
  nextCursor: string | null;
}

// -----------------------------------------------------------------------------
// Portal
// -----------------------------------------------------------------------------

export interface PortalAppointmentOptions {
  professionals: AgendaProfessional[];
  services: Service[];
  timezone: string;
  rules: typeof APPOINTMENT_RULES;
  /** Puede solicitar otra (no llegó al máximo de citas abiertas). */
  canRequest: boolean;
}

export const slotsQuerySchema = z
  .object({
    membershipId: z.uuid(),
    serviceId: z.uuid().optional(),
    from: isoDate(),
    to: isoDate(),
  })
  .refine((v) => v.from <= v.to, { error: 'La fecha final es antes de la inicial.', path: ['to'] })
  // Un mes completo para el calendario del portal (hasta maxDaysAhead).
  .refine((v) => Date.parse(v.to) - Date.parse(v.from) <= APPOINTMENT_RULES.maxDaysAhead * 86_400_000, { error: 'Elegí hasta un mes.', path: ['to'] });
export type SlotsQuery = z.infer<typeof slotsQuerySchema>;

export interface Slot {
  startsAt: string;
  endsAt: string;
}

export interface SlotList {
  timezone: string;
  durationMin: number;
  slots: Slot[];
}

export const appointmentRequestSchema = z.object({
  membershipId: z.uuid({ error: 'Elegí con quién es la cita.' }),
  serviceId: z.uuid().nullish().transform((v) => v ?? null),
  startsAt: isoInstant(),
  mode: z.enum(APPOINTMENT_MODES).default('in_person'),
  notes: optionalText(500),
});
export type AppointmentRequest = z.infer<typeof appointmentRequestSchema>;

export const appointmentCancelSchema = z.object({ reason: optionalText(300) });
export type AppointmentCancel = z.infer<typeof appointmentCancelSchema>;
