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

export function availableSlots(req: SlotRequest): ComputedSlot[] {
  const earliest = req.now.getTime() + req.minNoticeHours * 3_600_000;
  const latest = req.now.getTime() + req.maxDaysAhead * 86_400_000;
  const durationMs = req.durationMin * 60_000;
  const seen = new Map<number, ComputedSlot>();
  for (let date = req.from; date <= req.to; date = addDaysIso(date, 1)) {
    const dow = weekdayMondayZero(date) + 1;
    for (const w of req.windows) {
      if (w.dayOfWeek !== dow || w.slotMinutes <= 0) continue;
      const end = toMinutes(w.endTime);
      for (let start = toMinutes(w.startTime); start + req.durationMin <= end; start += w.slotMinutes) {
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
