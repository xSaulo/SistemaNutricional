import { addDaysIso, weekdayMondayZero } from './adherence';
import { zonedDateTimeToUtc } from './questionnaire';

/**
 * Espacios libres para citas (D90). El horario de atención de un profesional
 * son ventanas por día de la semana, en la zona horaria de la organización.
 * Cada ventana ofrece citas que empiezan cada `slotMinutes` y terminan dentro
 * de la ventana. Un espacio no se ofrece si choca con una cita confirmada o
 * por confirmar, si es demasiado pronto o si está demasiado lejos.
 */
export const APPOINTMENT_SLOTS_VERSION = 'slots-v1';

export interface SlotWindow {
  /** 1 = lunes … 7 = domingo. */
  dayOfWeek: number;
  /** "HH:MM" o "HH:MM:SS". */
  startTime: string;
  endTime: string;
  slotMinutes: number;
}

export interface BusyInterval {
  startsAt: Date;
  endsAt: Date;
}

export interface SlotRequest {
  windows: readonly SlotWindow[];
  busy: readonly BusyInterval[];
  /** Días "AAAA-MM-DD" (en la zona de la organización), ambos incluidos. */
  from: string;
  to: string;
  durationMin: number;
  timeZone: string;
  now: Date;
  minNoticeHours: number;
  maxDaysAhead: number;
}

export interface ComputedSlot {
  startsAt: Date;
  endsAt: Date;
}

const toMinutes = (t: string) => {
  const [h, m] = t.split(':').map(Number) as [number, number];
  return h * 60 + m;
};
const toHhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** Minutos desde la medianoche en que empieza cada cita que cabe en una ventana. */
function windowStarts(w: SlotWindow, durationMin: number): number[] {
  const out: number[] = [];
  if (w.slotMinutes <= 0 || durationMin <= 0) return out;
  const end = toMinutes(w.endTime);
  for (let start = toMinutes(w.startTime); start + durationMin <= end; start += w.slotMinutes) out.push(start);
  return out;
}

/**
 * Horario de atención de un profesional (D146): las horas de cada día, su
 * hora de almuerzo y cuánto dura cada cita. Con la duración, las citas van
 * una detrás de otra desde la hora de entrada (de 8 a 9, de 9 a 10…) y
 * vuelven a empezar al terminar el almuerzo. Sin duración se usa el paso de
 * cada ventana (D90), como antes.
 */
export interface ProfessionalSchedule {
  windows: readonly { dayOfWeek: number; startTime: string; endTime: string; slotMinutes?: number }[];
  /** Minutos de cada cita; null = sin definir (se usa el servicio o 60). */
  appointmentMinutes: number | null;
  lunch: { startTime: string; endTime: string } | null;
}

/** Las ventanas que ofrecen citas: sin la hora de almuerzo y con el paso de la duración. */
export function scheduleWindows(s: ProfessionalSchedule): SlotWindow[] {
  const lunchStart = s.lunch ? toMinutes(s.lunch.startTime) : null;
  const lunchEnd = s.lunch ? toMinutes(s.lunch.endTime) : null;
  const out: SlotWindow[] = [];
  for (const w of s.windows) {
    const slotMinutes = s.appointmentMinutes ?? w.slotMinutes ?? 30;
    const start = toMinutes(w.startTime);
    const end = toMinutes(w.endTime);
    const parts: [number, number][] =
      lunchStart !== null && lunchEnd !== null && lunchStart < end && start < lunchEnd
        ? [
            [start, Math.min(end, lunchStart)],
            [Math.max(start, lunchEnd), end],
          ]
        : [[start, end]];
    for (const [a, b] of parts) {
      if (b > a) out.push({ dayOfWeek: w.dayOfWeek, startTime: toHhmm(a), endTime: toHhmm(b), slotMinutes });
    }
  }
  return out;
}

/** Igual a APPOINTMENT_RULES.defaultDurationMin. */
const APPOINTMENT_DEFAULT_DURATION_MIN = 60;

/** Cuánto dura una cita con ese profesional: lo que él dice, si no el servicio, si no 60 minutos. */
export function bookingDuration(professionalMinutes: number | null | undefined, serviceMinutes: number | null | undefined): number {
  return professionalMinutes ?? serviceMinutes ?? APPOINTMENT_DEFAULT_DURATION_MIN;
}
export interface DayBlock {
  /** "HH:MM" en la zona de la organización. */
  startTime: string;
  endTime: string;
  kind: 'appointment' | 'lunch';
}

/**
 * Cómo queda un día de la semana: las citas en orden y el almuerzo en su
 * lugar. Es la vista previa del horario; no mira citas ni anticipación.
 */
export function dayBlocks(s: ProfessionalSchedule, dayOfWeek: number, durationMin: number): DayBlock[] {
  const blocks: DayBlock[] = [];
  const seen = new Set<number>();
  for (const w of scheduleWindows(s)) {
    if (w.dayOfWeek !== dayOfWeek) continue;
    for (const start of windowStarts(w, durationMin)) {
      if (seen.has(start)) continue;
      seen.add(start);
      blocks.push({ startTime: toHhmm(start), endTime: toHhmm(start + durationMin), kind: 'appointment' });
    }
  }
  const works = s.windows.some((w) => w.dayOfWeek === dayOfWeek);
  if (works && s.lunch) {
    const lunchStart = toMinutes(s.lunch.startTime);
    const lunchEnd = toMinutes(s.lunch.endTime);
    const inside = s.windows.some((w) => w.dayOfWeek === dayOfWeek && lunchStart < toMinutes(w.endTime) && toMinutes(w.startTime) < lunchEnd);
    if (inside) blocks.push({ startTime: s.lunch.startTime, endTime: s.lunch.endTime, kind: 'lunch' });
  }
  return blocks.sort((a, b) => a.startTime.localeCompare(b.startTime));
}

export function availableSlots(req: SlotRequest): ComputedSlot[] {
  const earliest = req.now.getTime() + req.minNoticeHours * 3_600_000;
  const latest = req.now.getTime() + req.maxDaysAhead * 86_400_000;
  const durationMs = req.durationMin * 60_000;
  const seen = new Map<number, ComputedSlot>();
  for (let date = req.from; date <= req.to; date = addDaysIso(date, 1)) {
    const dow = weekdayMondayZero(date) + 1;
    for (const w of req.windows) {
      if (w.dayOfWeek !== dow) continue;
      for (const start of windowStarts(w, req.durationMin)) {
        const startsAt = zonedDateTimeToUtc(date, toHhmm(start), req.timeZone);
        const t = startsAt.getTime();
        if (t < earliest || t > latest || seen.has(t)) continue;
        const endsAt = new Date(t + durationMs);
        if (req.busy.some((b) => b.startsAt.getTime() < endsAt.getTime() && t < b.endsAt.getTime())) continue;
        seen.set(t, { startsAt, endsAt });
      }
    }
  }
  return [...seen.values()].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

/** Fecha y hora de una cita para avisos: «jueves, 18 de diciembre, 9:00 a. m.». */
export function formatAppointmentWhen(at: Date | string, timeZone: string): string {
  const d = typeof at === 'string' ? new Date(at) : at;
  const date = new Intl.DateTimeFormat('es-CR', { timeZone, weekday: 'long', day: 'numeric', month: 'long' }).format(d);
  const time = new Intl.DateTimeFormat('es-CR', { timeZone, hour: 'numeric', minute: '2-digit' }).format(d);
  return `${date}, ${time}`;
}
