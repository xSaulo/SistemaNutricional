/**
 * Adherencia diaria al plan: qué tanto del día planificado cumplió el cliente.
 *
 * Cada parte (comidas, suplementos, agua y entrenamiento) da una proporción
 * entre 0 y 1. La nota del día es el promedio ponderado de las partes que el
 * plan pide ese día; una parte sin nada planificado no cuenta. Una comida
 * marcada "no la comí" cuenta como no cumplida. El agua de más no compensa
 * otras partes (su proporción llega a 1 como máximo).
 */

export const ADHERENCE_FORMULA_VERSION = 'adherence-v1';

/** Peso de cada parte en la nota del día (versión adherence-v1). */
export const ADHERENCE_WEIGHTS = { meals: 0.6, supplements: 0.15, water: 0.25, workouts: 0.4 } as const;

export interface DayCounts {
  mealsPlanned: number;
  mealsDone: number;
  supplementsPlanned: number;
  supplementsDone: number;
  waterGoalMl: number;
  waterMl: number;
  workoutsPlanned: number;
  workoutsDone: number;
}

const ratio = (done: number, planned: number) => Math.min(Math.max(done, 0) / planned, 1);

/**
 * Nota del día de 0 a 100, con dos decimales. Devuelve null si ese día no
 * había nada planificado (no se puede cumplir ni incumplir).
 */
export function adherenceScore(c: DayCounts): number | null {
  const parts: Array<[number, number]> = [];
  if (c.mealsPlanned > 0) parts.push([ADHERENCE_WEIGHTS.meals, ratio(c.mealsDone, c.mealsPlanned)]);
  if (c.supplementsPlanned > 0) parts.push([ADHERENCE_WEIGHTS.supplements, ratio(c.supplementsDone, c.supplementsPlanned)]);
  if (c.waterGoalMl > 0) parts.push([ADHERENCE_WEIGHTS.water, ratio(c.waterMl, c.waterGoalMl)]);
  if (c.workoutsPlanned > 0) parts.push([ADHERENCE_WEIGHTS.workouts, ratio(c.workoutsDone, c.workoutsPlanned)]);
  if (!parts.length) return null;
  const weight = parts.reduce((s, [w]) => s + w, 0);
  const score = (parts.reduce((s, [w, r]) => s + w * r, 0) / weight) * 100;
  return Math.round(score * 100) / 100;
}

/** Día de la semana de una fecha "AAAA-MM-DD", con lunes = 0 (como las máscaras de días del plan). */
export function weekdayMondayZero(date: string): number {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** Suma días a una fecha "AAAA-MM-DD". */
export function addDaysIso(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Días entre dos fechas "AAAA-MM-DD" (to − from). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** "AAAA-MM-DD" de un instante en la zona horaria dada. */
export function dateInZone(timeZone: string, at: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Lo que define los días que cubre un plan o una rutina publicada. */
export interface DatedSpan {
  validFrom: string;
  validTo: string | null;
  archivedAt: Date | null;
}

/** ¿Cubre ese día? Lo archivado deja de cubrir desde el día en que se archivó. */
export function spanCovers(span: DatedSpan, date: string, timeZone: string): boolean {
  if (span.validFrom > date) return false;
  if (span.validTo && span.validTo < date) return false;
  if (span.archivedAt && dateInZone(timeZone, span.archivedAt) <= date) return false;
  return true;
}

/** El que cubre el día: el publicado más reciente, si se traslapan (vienen del más reciente al más viejo). */
export function coveringSpan<T extends DatedSpan>(spans: readonly T[], date: string, timeZone: string): T | null {
  return spans.find((s) => spanCovers(s, date, timeZone)) ?? null;
}
