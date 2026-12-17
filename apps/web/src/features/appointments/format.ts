import { dateInZone } from '@sn/shared';

const cache = new Map<string, Intl.DateTimeFormat>();
function fmt(timeZone: string, kind: 'time' | 'day' | 'full'): Intl.DateTimeFormat {
  const key = `${timeZone}|${kind}`;
  let f = cache.get(key);
  if (!f) {
    const options: Intl.DateTimeFormatOptions =
      kind === 'time'
        ? { timeZone, hour: 'numeric', minute: '2-digit' }
        : kind === 'day'
          ? { timeZone, weekday: 'long', day: 'numeric', month: 'long' }
          : { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' };
    f = new Intl.DateTimeFormat('es-CR', options);
    cache.set(key, f);
  }
  return f;
}

/** "9:00 a. m." en la zona de la organización. */
export const formatTime = (iso: string, timeZone: string) => fmt(timeZone, 'time').format(new Date(iso));

/** "lunes, 21 de diciembre" de un día "AAAA-MM-DD". */
export const formatDay = (date: string, timeZone: string) => {
  const text = fmt(timeZone, 'day').format(new Date(`${date}T12:00:00Z`));
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** "lun, 21 dic, 9:00 a. m." */
export const formatWhen = (iso: string, timeZone: string) => fmt(timeZone, 'full').format(new Date(iso));

/** Día "AAAA-MM-DD" de una hora, en la zona de la organización. */
export const dayOf = (iso: string, timeZone: string) => dateInZone(timeZone, new Date(iso));

/** Agrupa por día, en orden. */
export function groupByDay<T extends { startsAt: string }>(items: readonly T[], timeZone: string): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const day = dayOf(item.startsAt, timeZone);
    map.set(day, [...(map.get(day) ?? []), item]);
  }
  return [...map.entries()];
}
