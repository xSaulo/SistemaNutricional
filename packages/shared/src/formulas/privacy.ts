import { addDaysIso, weekdayMondayZero } from './adherence';

/**
 * Suma días hábiles (de lunes a viernes) a una fecha "AAAA-MM-DD". Los
 * feriados no se descuentan: el plazo queda un poco más corto que el legal,
 * nunca más largo (D100).
 */
export function addBusinessDays(date: string, days: number): string {
  let d = date;
  let left = days;
  while (left > 0) {
    d = addDaysIso(d, 1);
    if (weekdayMondayZero(d) < 5) left--;
  }
  return d;
}
