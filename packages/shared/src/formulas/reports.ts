import type { AdherenceDay } from '../schemas/checklist';
import type { AdherenceWeek } from '../schemas/reports';
import { mondayOf } from './questionnaire';

type WeekTotals = Omit<AdherenceWeek, 'weekStart'>;

const emptyTotals = (): WeekTotals => ({
  days: 0,
  daysCounted: 0,
  averagePct: null,
  mealsPlanned: 0,
  mealsDone: 0,
  supplementsPlanned: 0,
  supplementsDone: 0,
  workoutsPlanned: 0,
  workoutsDone: 0,
  waterGoalMl: 0,
  waterMl: 0,
});

const round1 = (v: number) => Math.round(v * 10) / 10;

/** Suma días ya terminados (hoy no cuenta) y promedia la nota de los que tenían algo planificado. */
function total(days: readonly AdherenceDay[]): WeekTotals {
  const t = emptyTotals();
  let sum = 0;
  for (const d of days) {
    if (d.isToday) continue;
    t.days += 1;
    t.mealsPlanned += d.mealsPlanned;
    t.mealsDone += d.mealsDone;
    t.supplementsPlanned += d.supplementsPlanned;
    t.supplementsDone += d.supplementsDone;
    t.workoutsPlanned += d.workoutsPlanned;
    t.workoutsDone += d.workoutsDone;
    t.waterGoalMl += d.waterGoalMl;
    t.waterMl += d.waterMl;
    if (d.scorePct !== null) {
      t.daysCounted += 1;
      sum += d.scorePct;
    }
  }
  t.averagePct = t.daysCounted ? round1(sum / t.daysCounted) : null;
  return t;
}

/**
 * Agrupa el cumplimiento diario por semana (de lunes a domingo). Una semana
 * que empieza antes del rango lleva solo los días del rango. Los totales son
 * del rango completo.
 */
export function weeklyAdherence(days: readonly AdherenceDay[]): { weeks: AdherenceWeek[]; totals: WeekTotals } {
  const groups = new Map<string, AdherenceDay[]>();
  for (const d of days) {
    const key = mondayOf(d.day);
    const list = groups.get(key);
    if (list) list.push(d);
    else groups.set(key, [d]);
  }
  const weeks = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([weekStart, list]) => ({ weekStart, ...total(list) }));
  return { weeks, totals: total(days) };
}

/** Cambio entre dos valores, redondeado a los decimales de la métrica. */
export function metricChange(start: number, end: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round((end - start) * f) / f;
}

/** Promedio redondeado a una cifra decimal, o null si no hay valores. */
export function average(values: readonly number[]): number | null {
  return values.length ? round1(values.reduce((s, v) => s + v, 0) / values.length) : null;
}
