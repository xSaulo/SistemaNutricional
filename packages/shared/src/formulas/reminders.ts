import { addDaysIso, dateInZone, weekdayMondayZero } from './adherence';
import { zonedDateTimeToUtc } from './questionnaire';

/**
 * Calendario de los recordatorios (D78). Un recordatorio tiene una hora del
 * día y una máscara de días (lunes = bit 1, domingo = bit 64), en la zona
 * horaria de la organización. Con minutos de espera, avisa esa cantidad de
 * minutos después de la hora, y solo si la casilla sigue pendiente.
 */
export const REMINDER_SCHEDULE_VERSION = 'reminders-v1';

export interface ReminderTiming {
  /** "HH:MM" o "HH:MM:SS". */
  timeOfDay: string;
  /** Máscara de días, lunes = 1, martes = 2 … domingo = 64. */
  daysOfWeek: number;
  /** Minutos después de la hora en que sale el aviso. */
  graceMinutes: number;
}

export interface ReminderFire {
  /** Día del recordatorio (el de la hora, no el del aviso). */
  date: string;
  fireAt: Date;
}

/** ¿Ese día "AAAA-MM-DD" está en la máscara? */
export function dayInMask(daysOfWeek: number, date: string): boolean {
  return (daysOfWeek & (1 << weekdayMondayZero(date))) !== 0;
}

/** Próximo aviso estrictamente después de `after`, o null si la máscara no tiene días. */
export function nextReminderFire(t: ReminderTiming, timeZone: string, after: Date = new Date()): ReminderFire | null {
  if ((t.daysOfWeek & 127) === 0) return null;
  const time = t.timeOfDay.slice(0, 5);
  const graceMs = t.graceMinutes * 60_000;
  // Se arranca un día antes por si la espera hace que el aviso de ayer caiga hoy.
  const start = addDaysIso(dateInZone(timeZone, after), -1);
  for (let i = 0; i <= 8; i++) {
    const date = addDaysIso(start, i);
    if (!dayInMask(t.daysOfWeek, date)) continue;
    const fireAt = new Date(zonedDateTimeToUtc(date, time, timeZone).getTime() + graceMs);
    if (fireAt.getTime() > after.getTime()) return { date, fireAt };
  }
  return null;
}

/** Día del recordatorio que sale en `fireAt` (resta la espera antes de ver la fecha). */
export function reminderDateOf(fireAt: Date, graceMinutes: number, timeZone: string): string {
  return dateInZone(timeZone, new Date(fireAt.getTime() - graceMinutes * 60_000));
}
