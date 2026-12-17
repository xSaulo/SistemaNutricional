import { addDaysIso, dateInZone, daysBetween, weekdayMondayZero } from './adherence';

/**
 * Calendario del cuestionario semanal (D72): en qué fecha y hora se envía,
 * qué semana evalúa y hasta cuándo se puede contestar.
 */

export const QUESTIONNAIRE_SCHEDULE_VERSION = 'questionnaire-schedule-v1';

/** Lo que define cuándo le toca el cuestionario a un cliente. */
export interface QuestionnaireCadence {
  /** 1 = lunes … 7 = domingo. */
  dayOfWeek: number;
  /** "HH:MM" en la zona horaria de la organización. */
  sendTime: string;
  everyNWeeks: number;
  /** Desde cuándo corre: ancla la frecuencia cada N semanas. */
  startsOn: string;
  responseWindowHours: number;
}

export interface QuestionnaireOccurrence {
  /** Fecha local del envío. */
  sendDate: string;
  sendAt: Date;
  dueAt: Date;
  /** Lunes de la semana que evalúa. */
  periodStart: string;
}

/** Lunes de la semana de una fecha "AAAA-MM-DD". */
export function mondayOf(date: string): string {
  return addDaysIso(date, -weekdayMondayZero(date));
}

/**
 * Semana que evalúa un cuestionario enviado en sendDate: la que termina el día
 * anterior al envío. Si sale el lunes, evalúa la semana pasada; si sale el
 * domingo, la que termina ese domingo.
 */
export function periodStartFor(sendDate: string): string {
  return mondayOf(addDaysIso(sendDate, -1));
}

/** Diferencia (ms) entre la hora local de la zona y UTC en un instante. */
function zoneOffsetMs(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const local = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return local - Math.floor(at.getTime() / 1000) * 1000;
}

/** Instante en que el reloj de la zona marca la fecha y hora dadas. */
export function zonedDateTimeToUtc(date: string, time: string, timeZone: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  let guess = wall - zoneOffsetMs(timeZone, new Date(wall));
  // Un segundo intento corrige el caso en que el cambio de horario cae entre medio.
  guess = wall - zoneOffsetMs(timeZone, new Date(guess));
  return new Date(guess);
}

function occurrence(c: QuestionnaireCadence, timeZone: string, sendDate: string): QuestionnaireOccurrence {
  const sendAt = zonedDateTimeToUtc(sendDate, c.sendTime, timeZone);
  return {
    sendDate,
    sendAt,
    dueAt: new Date(sendAt.getTime() + c.responseWindowHours * 3_600_000),
    periodStart: periodStartFor(sendDate),
  };
}

/** Fecha del envío número k (k = 0 es la primera semana del calendario). */
function sendDateAt(c: QuestionnaireCadence, k: number): string {
  return addDaysIso(mondayOf(c.startsOn), 7 * c.everyNWeeks * k + (c.dayOfWeek - 1));
}

/** Índice del último envío cuya fecha no pasa de `date` (puede ser negativo). */
function lastIndexOnOrBefore(c: QuestionnaireCadence, date: string): number {
  const days = daysBetween(mondayOf(c.startsOn), date) - (c.dayOfWeek - 1);
  return Math.floor(days / (7 * c.everyNWeeks));
}

/** El envío más reciente que ya salió (o null si todavía no sale el primero). */
export function latestOccurrence(c: QuestionnaireCadence, timeZone: string, now: Date = new Date()): QuestionnaireOccurrence | null {
  const today = dateInZone(timeZone, now);
  for (let k = lastIndexOnOrBefore(c, today); k >= 0; k--) {
    const date = sendDateAt(c, k);
    if (date < c.startsOn) return null;
    const occ = occurrence(c, timeZone, date);
    if (occ.sendAt.getTime() <= now.getTime()) return occ;
  }
  return null;
}

/** El próximo envío después de now. */
export function nextOccurrence(c: QuestionnaireCadence, timeZone: string, now: Date = new Date()): QuestionnaireOccurrence {
  const today = dateInZone(timeZone, now);
  let k = Math.max(0, lastIndexOnOrBefore(c, today));
  for (;;) {
    const date = sendDateAt(c, k);
    if (date >= c.startsOn) {
      const occ = occurrence(c, timeZone, date);
      if (occ.sendAt.getTime() > now.getTime()) return occ;
    }
    k++;
  }
}

/** Un envío fuera del calendario ("enviar ahora"): evalúa la semana del día anterior, como los demás. */
export function manualOccurrence(responseWindowHours: number, timeZone: string, now: Date = new Date()): QuestionnaireOccurrence {
  const sendDate = dateInZone(timeZone, now);
  return {
    sendDate,
    sendAt: now,
    dueAt: new Date(now.getTime() + responseWindowHours * 3_600_000),
    periodStart: periodStartFor(sendDate),
  };
}
