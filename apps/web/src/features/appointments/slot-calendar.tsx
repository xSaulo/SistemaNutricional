import { addDaysIso, type Slot, weekdayMondayZero } from '@sn/shared';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { dayOf, formatDay, formatTime } from './format';

/**
 * Calendario del mes con los espacios libres de una persona y las horas del
 * día elegido, para que el equipo agende (D154). Mismo aspecto que «Pedir una
 * cita» del portal (D148), pero sin pasos propios: quien lo usa decide qué
 * pasa al elegir la hora.
 */

const WEEK_HEAD = ['L', 'K', 'M', 'J', 'V', 'S', 'D'] as const;
const WEEK_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'] as const;

const monthKey = (date: string) => date.slice(0, 7);
const monthStart = (key: string) => `${key}-01`;
function shiftMonth(key: string, by: number): string {
  const [y, m] = key.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
function monthLabel(key: string): string {
  const text = new Intl.DateTimeFormat('es-CR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${monthStart(key)}T12:00:00Z`));
  return text.charAt(0).toUpperCase() + text.slice(1);
}
function monthGrid(key: string): (string | null)[] {
  const first = monthStart(key);
  const cells: (string | null)[] = Array.from({ length: weekdayMondayZero(first) }, () => null);
  for (let d = first; monthKey(d) === key; d = addDaysIso(d, 1)) cells.push(d);
  while (cells.length % 7) cells.push(null);
  return cells;
}

export function SlotCalendar({
  slots,
  timeZone,
  today,
  lastDay,
  durationMin,
  selected,
  onSelect,
}: {
  slots: readonly Slot[];
  timeZone: string;
  today: string;
  lastDay: string;
  durationMin: number;
  selected: Slot | null;
  onSelect: (slot: Slot) => void;
}) {
  const byDay = useMemo(() => {
    const map = new Map<string, Slot[]>();
    for (const s of slots) {
      const d = dayOf(s.startsAt, timeZone);
      map.set(d, [...(map.get(d) ?? []), s]);
    }
    return map;
  }, [slots, timeZone]);
  const firstFree = [...byDay.keys()].sort()[0] ?? null;
  const [day, setDay] = useState<string | null>(selected ? dayOf(selected.startsAt, timeZone) : null);
  const shownDay = day && byDay.has(day) ? day : firstFree;
  const [month, setMonth] = useState(monthKey(shownDay ?? today));
  // Con otra persona u otro servicio, el calendario abre en su primer día libre.
  useEffect(() => {
    if (firstFree && !(day && byDay.has(day))) setMonth(monthKey(firstFree));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstFree]);
  const times = shownDay ? (byDay.get(shownDay) ?? []) : [];

  return (
    <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_11rem]">
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="font-medium">{monthLabel(month)}</p>
          <div className="flex gap-1">
            <Button type="button" size="sm" variant="ghost" aria-label="Mes anterior" disabled={month <= monthKey(today)} onClick={() => setMonth(shiftMonth(month, -1))}>
              <ChevronLeft className="size-4" aria-hidden />
            </Button>
            <Button type="button" size="sm" variant="ghost" aria-label="Mes siguiente" disabled={month >= monthKey(lastDay)} onClick={() => setMonth(shiftMonth(month, 1))}>
              <ChevronRight className="size-4" aria-hidden />
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground" aria-hidden>
          {WEEK_HEAD.map((d) => (
            <span key={d} className="py-1">
              {d}
            </span>
          ))}
        </div>
        <div key={month} className="animate-enter grid grid-cols-7 gap-1" role="group" aria-label={`Días de ${monthLabel(month)}`}>
          {monthGrid(month).map((d, i) => {
            if (!d) return <span key={`blank-${i}`} />;
            const count = byDay.get(d)?.length ?? 0;
            const isSelected = d === shownDay;
            const n = Number(d.slice(8));
            const name = `${WEEK_NAMES[weekdayMondayZero(d)]} ${n}`;
            return (
              <button
                key={d}
                type="button"
                disabled={count === 0}
                aria-pressed={isSelected}
                aria-label={count ? `${name}, ${count} ${count === 1 ? 'espacio libre' : 'espacios libres'}` : `${name}, sin espacios`}
                onClick={() => setDay(d)}
                className={cn(
                  'relative mx-auto flex aspect-square w-full max-w-11 items-center justify-center rounded-full text-sm tabular-nums transition-colors',
                  count === 0 && 'cursor-default text-muted-foreground/50',
                  count > 0 && !isSelected && 'bg-secondary font-semibold text-secondary-foreground hover:bg-ink-2',
                  isSelected && 'bg-primary font-semibold text-primary-foreground',
                )}
              >
                {n}
                {d === today && <span aria-hidden className={cn('absolute bottom-1 size-1 rounded-full', isSelected ? 'bg-primary-foreground' : 'bg-primary')} />}
              </button>
            );
          })}
        </div>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">{shownDay ? formatDay(shownDay, timeZone) : 'Elegí un día'}</p>
        <p className="text-xs text-muted-foreground">Citas de {durationMin} min</p>
        <div key={shownDay ?? 'none'} className="grid max-h-72 grid-cols-3 gap-2 overflow-y-auto pr-1 sm:grid-cols-1" role="group" aria-label="Horas libres">
          {times.map((s, i) => {
            const chosen = selected?.startsAt === s.startsAt;
            return (
              <button
                key={s.startsAt}
                type="button"
                aria-pressed={chosen}
                style={{ animationDelay: `${Math.min(i, 10) * 20}ms` }}
                onClick={() => onSelect(s)}
                className={cn(
                  'animate-enter whitespace-nowrap rounded-md border px-2 py-2 text-sm font-medium transition-colors',
                  chosen ? 'animate-pop border-primary bg-primary text-primary-foreground' : 'border-primary/40 text-primary hover:border-primary hover:bg-secondary',
                )}
              >
                {formatTime(s.startsAt, timeZone)}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
