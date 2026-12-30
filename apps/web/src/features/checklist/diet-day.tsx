import {
  addDaysIso,
  type AdherenceDay,
  checkedItemsOf,
  type ChecklistDay,
  type ChecklistMeal,
  type DayNutrition,
  dayNutrition,
  MEAL_TYPES,
  type MealPlanItem,
  type Nutrients,
  sumNutrients,
  weekdayMondayZero,
} from '@sn/shared';
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Droplet, Ellipsis, FileDown, Flame, Pill, RotateCcw, Utensils, X } from 'lucide-react';
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { celebrate, dismissCelebration } from '@/components/form/celebrate';
import { daysLabel, exchangesLabel, MEAL_LOOK } from '@/features/nutrition/plan-view';
import { itemParts, mergeItems } from '@/features/nutrition/portion-text';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDate, formatNumber } from '@/lib/format';
import { SupplementRow, WaterCard } from './checklist-day';
import { FoodIcon } from './food-icon';
import type { ChecklistAction } from './queries';

/**
 * Dieta del portal (D163): la semana para ir a días anteriores, las calorías y
 * los macronutrientes del día que se van sumando con cada check, y cada tiempo
 * de comida con sus alimentos, porción, gramos, kcal y un check por alimento
 * (y uno para toda la comida).
 */

const WEEK_LETTERS = ['L', 'K', 'M', 'J', 'V', 'S', 'D'];
const WEEK_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

export const MACRO_LOOK = [
  { key: 'proteinG', label: 'Proteínas', bar: 'bg-info-soft-foreground', soft: 'bg-info-soft' },
  { key: 'carbsG', label: 'Carbohidratos', bar: 'bg-warning-soft-foreground', soft: 'bg-warning-soft' },
  { key: 'fatG', label: 'Grasas', bar: 'bg-violet-soft-foreground', soft: 'bg-violet-soft' },
] as const;

// -----------------------------------------------------------------------------
// Números que suben
// -----------------------------------------------------------------------------

/**
 * El número va del valor anterior al nuevo en un instante, para que se vea
 * sumar (o restar al desmarcar). Corre también con «menos movimiento»: es un
 * conteo corto, sin desplazamientos.
 */
export function useCountUp(value: number, ms = 600, fromZero = false): number {
  // fromZero: la primera vez cuenta desde 0 (cifras del Inicio que «se llenan» al entrar).
  const [shown, setShown] = useState(fromZero ? 0 : value);
  const from = useRef(fromZero ? 0 : value);
  useEffect(() => {
    const start = from.current;
    if (start === value) {
      from.current = value;
      setShown(value);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.max(0, Math.min(1, (t - t0) / ms));
      const eased = 1 - Math.pow(1 - p, 4);
      const v = start + (value - start) * eased;
      from.current = v;
      setShown(v);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return shown;
}

function CountUp({ value, decimals = 0 }: { value: number; decimals?: number }) {
  return <>{formatNumber(useCountUp(value), decimals)}</>;
}

// -----------------------------------------------------------------------------
// Semana
// -----------------------------------------------------------------------------

/** Lunes de la semana de esa fecha. */
export function mondayOf(date: string): string {
  return addDaysIso(date, -weekdayMondayZero(date));
}

function dotTone(d: AdherenceDay | undefined): string {
  if (!d || d.scorePct === null) return 'bg-transparent';
  if (d.scorePct >= 80) return 'bg-primary';
  if (d.scorePct > 0) return 'bg-warning-soft-foreground';
  return d.isToday ? 'bg-transparent' : 'bg-input';
}

/** Tira de la semana: cada día con su número y un punto según cuánto cumplió. */
export function WeekStrip({
  date,
  today,
  days,
  onSelect,
}: {
  date: string;
  today: string;
  days: readonly AdherenceDay[] | undefined;
  onSelect: (d: string) => void;
}) {
  const monday = mondayOf(date);
  const byDay = new Map((days ?? []).map((d) => [d.day, d]));
  const week = Array.from({ length: 7 }, (_, i) => addDaysIso(monday, i));
  const month = new Intl.DateTimeFormat('es-CR', { month: 'long', year: 'numeric' }).format(new Date(`${date}T12:00:00`));
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onSelect(addDaysIso(date, -7))}
          className="grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Semana anterior"
        >
          <ChevronLeft className="size-5" />
        </button>
        <div className="text-center">
          <p className="text-sm font-semibold first-letter:uppercase">{month}</p>
          {date !== today && (
            <button type="button" onClick={() => onSelect(today)} className="text-xs font-semibold text-primary hover:underline">
              Volver a hoy
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => onSelect(addDaysIso(date, 7))}
          className="grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Semana siguiente"
        >
          <ChevronRight className="size-5" />
        </button>
      </div>
      <ol className="grid grid-cols-7 gap-1" aria-label="Días de la semana">
        {week.map((d, i) => {
          const selected = d === date;
          const isToday = d === today;
          const info = byDay.get(d);
          return (
            <li key={d}>
              <button
                type="button"
                onClick={() => onSelect(d)}
                aria-current={selected ? 'date' : undefined}
                aria-label={`${WEEK_NAMES[i]} ${Number(d.slice(8))}${isToday ? ', hoy' : ''}${info?.scorePct != null && d <= today ? `, ${formatNumber(info.scorePct, 0)} % cumplido` : ''}`}
                className={cn(
                  'group flex w-full flex-col items-center gap-1 rounded-2xl py-1.5 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  selected ? 'bg-primary text-primary-foreground shadow-md shadow-primary/25' : 'hover:bg-card',
                  d > today && !selected && 'opacity-55',
                )}
              >
                <span className={cn('text-[11px] font-medium', selected ? 'text-primary-foreground/80' : 'text-muted-foreground')}>{WEEK_LETTERS[i]}</span>
                <span
                  className={cn(
                    'grid size-8 place-items-center rounded-full text-sm font-bold tabular-nums',
                    isToday && !selected && 'bg-card text-primary ring-2 ring-primary/40',
                  )}
                >
                  {Number(d.slice(8))}
                </span>
                <span className={cn('size-1.5 rounded-full', selected && info?.scorePct != null && info.scorePct > 0 ? 'bg-accent' : dotTone(info))} />
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Calorías y macros
// -----------------------------------------------------------------------------

const ARC = 'M 20 100 A 80 80 0 0 1 180 100';
const ARC_LEN = Math.PI * 80;

/** Arco de las calorías: lo comido sobre la meta del día. */
function CalorieArc({ eaten, goal, children }: { eaten: number; goal: number; children: ReactNode }) {
  const id = useId();
  const pct = goal > 0 ? Math.min(1, eaten / goal) : 0;
  const over = goal > 0 && eaten > goal * 1.05;
  return (
    <div className="relative mx-auto w-full max-w-[17rem]">
      <svg viewBox="0 0 200 112" className="w-full overflow-visible" aria-hidden>
        <defs>
          <linearGradient id={`kcal-${id}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" style={{ stopColor: 'var(--accent)' }} />
            <stop offset="100%" style={{ stopColor: over ? 'var(--attention)' : 'var(--primary)' }} />
          </linearGradient>
        </defs>
        <path d={ARC} fill="none" strokeWidth="14" strokeLinecap="round" className="stroke-muted" />
        {/* Marcas de cuarto de camino. */}
        {[0.25, 0.5, 0.75].map((f) => {
          const a = Math.PI * (1 - f);
          return <circle key={f} cx={100 + 80 * Math.cos(a)} cy={100 - 80 * Math.sin(a)} r="2" className="fill-card" />;
        })}
        <path
          d={ARC}
          fill="none"
          strokeWidth="14"
          strokeLinecap="round"
          stroke={`url(#kcal-${id})`}
          strokeDasharray={ARC_LEN}
          strokeDashoffset={ARC_LEN * (1 - pct)}
          className="progress-motion"
          style={{ transition: 'stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms', opacity: pct > 0 ? 1 : 0 }}
        />
      </svg>
      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center">{children}</div>
    </div>
  );
}

function MacroBar({ label, eaten, goal, bar, soft }: { label: string; eaten: number; goal: number | null; bar: string; soft: string }) {
  const pct = goal ? Math.min(100, (eaten / goal) * 100) : 0;
  return (
    <div className="min-w-0">
      <p className="truncate text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-sm font-bold tabular-nums">
        <CountUp value={eaten} />
        <span className="font-medium text-muted-foreground">{goal ? ` / ${formatNumber(goal, 0)} g` : ' g'}</span>
      </p>
      <div
        className={cn('mt-1.5 h-2 overflow-hidden rounded-full', soft)}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={goal ?? undefined}
        aria-valuenow={Math.round(eaten)}
      >
        <div className={cn('progress-motion h-full rounded-full transition-[width] duration-[600ms] ease-[cubic-bezier(0.22,1,0.36,1)]', bar)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Lo de arriba de la dieta: semana, calorías, macros y cifras del día. */
function DayHero({ day, nut, week }: { day: ChecklistDay; nut: DayNutrition; week: ReactNode }) {
  const s = day.summary;
  const goal = nut.goal.energyKcal ?? 0;
  const left = Math.round(goal - nut.eaten.energyKcal);
  // El conteo vive aquí (no en el número) para que el rebote, que vuelve a montar el número, no lo corte.
  const kcalShown = useCountUp(nut.eaten.energyKcal);
  const mealsPct = s.mealsPlanned ? s.mealsDone / s.mealsPlanned : 0;
  return (
    <section
      aria-label="Resumen del día"
      className="relative overflow-hidden rounded-3xl border border-primary/10 bg-gradient-to-b from-secondary via-card to-card p-4 shadow-[0_8px_30px_-12px_rgb(var(--primary-rgb)/0.25)]"
    >
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 size-56 rounded-full bg-accent/20 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -left-20 top-24 size-48 rounded-full bg-primary/10 blur-3xl" />
      <div className="relative space-y-4">
        {week}
        {nut.available ? (
          <>
            <CalorieArc eaten={nut.eaten.energyKcal} goal={goal}>
              <Flame aria-hidden className="mb-0.5 size-5 text-primary" />
              <p className={cn('font-extrabold leading-none tracking-tight tabular-nums', goal >= 10000 ? 'text-2xl' : 'text-3xl')}>
                <span key={Math.round(nut.eaten.energyKcal)} className="progress-motion inline-block animate-bump">
                  {formatNumber(kcalShown, 0)}
                </span>
                <span className="text-lg font-semibold text-muted-foreground"> / {formatNumber(goal, 0)}</span>
              </p>
              <p className="mt-1 text-xs font-medium text-muted-foreground">
                kcal{' '}
                {left > 0 ? (
                  <>
                    · te quedan <span className="font-semibold text-foreground tabular-nums">{formatNumber(left, 0)}</span>
                  </>
                ) : left < -Math.round(goal * 0.05) ? (
                  <span className="text-attention">· {formatNumber(-left, 0)} sobre la meta</span>
                ) : (
                  <span className="font-semibold text-primary">· ¡meta cumplida!</span>
                )}
              </p>
            </CalorieArc>
            <div className="grid grid-cols-3 gap-3">
              {MACRO_LOOK.map((m) => (
                <MacroBar key={m.key} label={m.label} eaten={nut.eaten[m.key]} goal={nut.goal[m.key]} bar={m.bar} soft={m.soft} />
              ))}
            </div>
            {nut.goalSource === 'estimate' && <p className="text-center text-[11px] text-muted-foreground">Meta calculada con lo que trae tu plan de este día.</p>}
            {nut.eatenApprox && <p className="text-center text-[11px] text-muted-foreground">Algunas comidas se calcularon aproximadas.</p>}
          </>
        ) : (
          <CalorieArc eaten={mealsPct} goal={1}>
            <Utensils aria-hidden className="mb-1 size-5 text-primary" />
            <p className="text-3xl font-extrabold leading-none tabular-nums">
              {s.mealsDone}
              <span className="text-lg font-semibold text-muted-foreground"> / {s.mealsPlanned}</span>
            </p>
            <p className="mt-1 text-xs font-medium text-muted-foreground">comidas cumplidas</p>
          </CalorieArc>
        )}
        <div className="flex flex-wrap justify-center gap-2 text-xs font-semibold">
          {s.mealsPlanned > 0 && nut.available && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1.5 shadow-sm ring-1 ring-border">
              <Utensils aria-hidden className="size-3.5 text-primary" />
              {s.mealsDone} de {s.mealsPlanned} comidas
            </span>
          )}
          {(day.water.goalMl > 0 || day.water.totalMl > 0) && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1.5 shadow-sm ring-1 ring-border">
              <Droplet aria-hidden className="size-3.5 text-info-soft-foreground" />
              {formatNumber(day.water.totalMl / 1000, 2)}
              {day.water.goalMl > 0 && ` de ${formatNumber(day.water.goalMl / 1000, 1)}`} L
            </span>
          )}
          {s.scorePct !== null && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 text-primary-foreground shadow-sm">
              <Check aria-hidden className="size-3.5" strokeWidth={3} />
              {formatNumber(s.scorePct, 0)} % del día
            </span>
          )}
        </div>
      </div>
    </section>
  );
}

// -----------------------------------------------------------------------------
// Tiempos de comida
// -----------------------------------------------------------------------------

/** Botón redondo de check: vacío, marcado (verde con visto) o «no lo comí». */
export function CheckButton({
  checked,
  skipped = false,
  size = 'md',
  label,
  disabled,
  onClick,
}: {
  checked: boolean;
  skipped?: boolean;
  size?: 'md' | 'lg';
  label: string;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled || !onClick}
      onClick={onClick}
      className={cn(
        'grid shrink-0 place-items-center rounded-full border-2 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 enabled:active:scale-90',
        size === 'lg' ? 'size-10' : 'size-8',
        checked
          ? 'animate-ring border-transparent bg-primary text-primary-foreground shadow-md shadow-primary/30'
          : skipped
            ? 'border-transparent bg-muted text-muted-foreground'
            : 'border-input bg-card text-transparent enabled:hover:border-primary/60 enabled:hover:text-primary/40',
        !onClick && 'cursor-default',
      )}
    >
      {skipped ? (
        <X className="size-4" strokeWidth={3} />
      ) : (
        <Check key={checked ? 'on' : 'off'} className={cn(size === 'lg' ? 'size-5' : 'size-4', checked && 'animate-check')} strokeWidth={3.2} />
      )}
    </button>
  );
}

function macroLine(n: Nutrients): string {
  return `${formatNumber(n.proteinG, 0)} P · ${formatNumber(n.carbsG, 0)} C · ${formatNumber(n.fatG, 0)} G`;
}

function FoodRow({ item, checked, editable, onToggle }: { item: MealPlanItem; checked: boolean; editable: boolean; onToggle?: () => void }) {
  const p = itemParts(item);
  const measure = [p.measure, p.grams != null ? `${formatNumber(p.grams, 0)} g` : null].filter(Boolean);
  return (
    <li className={cn('flex items-center gap-3 rounded-2xl px-2 py-2 transition-colors', checked && 'bg-secondary/70')}>
      <FoodIcon name={item.foodName ?? item.description} group={item.foodGroup} />
      {/* El nombre nunca se corta: baja de línea y la porción va debajo, para cualquier ancho. */}
      <div className="min-w-0 flex-1">
        <p className={cn('font-semibold leading-tight [overflow-wrap:anywhere]', checked && 'text-secondary-foreground')}>{p.food || 'Alimento'}</p>
        {measure.length > 0 && (
          <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
            {measure[0]}
            {measure[1] && <span className="whitespace-nowrap tabular-nums"> · {measure[1]}</span>}
          </p>
        )}
        {p.note && <p className="text-xs leading-snug text-muted-foreground">{p.note}</p>}
      </div>
      <p className="shrink-0 whitespace-nowrap text-right text-sm font-bold leading-tight tabular-nums">
        {item.energyKcal != null ? (
          <>
            {formatNumber(item.energyKcal, 0)}
            <span className="block text-[11px] font-medium text-muted-foreground">kcal</span>
          </>
        ) : (
          '—'
        )}
      </p>
      <CheckButton
        checked={checked}
        label={`${checked ? 'Desmarcar' : 'Marcar'} ${p.food || 'alimento'}`}
        disabled={!editable}
        onClick={editable ? onToggle : undefined}
      />
    </li>
  );
}

function MealMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div ref={ref} className="relative" onClick={(e) => (e.target as HTMLElement).closest('[role=menuitem]') && setOpen(false)}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Más opciones de esta comida"
        onClick={() => setOpen((o) => !o)}
        className="grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Ellipsis className="size-5" />
      </button>
      {open && (
        <div role="menu" className="animate-pop absolute right-0 top-10 z-10 w-56 overflow-hidden rounded-2xl border bg-card p-1 shadow-xl">
          {children}
        </div>
      )}
    </div>
  );
}

function MenuItem({ onClick, children, disabled }: { onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-medium hover:bg-muted focus-visible:bg-muted focus-visible:outline-none disabled:opacity-50"
    >
      {children}
    </button>
  );
}

/**
 * Las líneas iguales de una opción (mismo alimento y medida) se ven como una
 * sola, con la cantidad sumada, como en la vista del plan (D155). Cada fila
 * guarda los ids de sus líneas: su check marca o desmarca todas.
 */
function foodRows(items: readonly MealPlanItem[]): Array<{ item: MealPlanItem; ids: string[] }> {
  const ids = new Map<string, string[]>();
  const firstOf = new Map<string, string>();
  for (const i of items) {
    const key = i.foodId && !i.description && i.unit ? `${i.foodId}|${i.unit}|${i.portionId ?? ''}` : null;
    const first = key ? (firstOf.get(key) ?? i.id) : i.id;
    if (key && !firstOf.has(key)) firstOf.set(key, i.id);
    ids.set(first, [...(ids.get(first) ?? []), i.id]);
  }
  return mergeItems(items).map((item) => ({ item, ids: ids.get(item.id) ?? [item.id] }));
}

function initialOption(meal: ChecklistMeal): string | null {
  if (meal.entry?.optionId) return meal.entry.optionId;
  const withChecks = meal.options.find((o) => o.items.some((i) => meal.checkedItems.includes(i.id)));
  return withChecks?.id ?? meal.options[0]?.id ?? null;
}

export function DietMealCard({
  meal,
  date,
  editable,
  onAction,
}: {
  meal: ChecklistMeal;
  date: string;
  editable: boolean;
  onAction?: (a: ChecklistAction) => void;
}) {
  const [optionId, setOptionId] = useState(() => initialOption(meal));
  const syncKey = `${meal.entry?.optionId ?? ''}|${meal.checkedItems.join(',')}`;
  useEffect(() => {
    if (meal.entry?.optionId || meal.checkedItems.length) setOptionId(initialOption(meal));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncKey]);

  const option = meal.options.find((o) => o.id === optionId) ?? meal.options[0] ?? null;
  const done = meal.entry?.status === 'done';
  const skipped = meal.entry?.status === 'skipped';
  const look = MEAL_LOOK[meal.mealType] ?? MEAL_LOOK.other;
  const canMark = editable && !!onAction;

  const isChecked = (id: string) => (done ? meal.entry!.optionId === option?.id : meal.checkedItems.includes(id));
  const items = option?.items ?? [];
  const rows = foodRows(items);
  const rowChecked = (r: { ids: string[] }) => r.ids.every(isChecked);
  const checkedCount = rows.filter(rowChecked).length;
  const eaten = done
    ? meal.entry!.optionId === option?.id
      ? option!.totals
      : null
    : checkedItemsOf(meal).length
      ? sumNutrients(checkedItemsOf(meal))
      : null;
  const total = option?.totals ?? meal.exchangeTotals;
  const exchanges = exchangesLabel(meal.exchanges);

  // Lo ya resuelto (cumplido o «no lo comí») se pliega a una línea para que el día no sea
  // una lista larguísima en el celular. Al cumplirla se ve el logro un momento y se pliega;
  // al deshacerla se vuelve a abrir.
  const settled = done || skipped;
  const [expanded, setExpanded] = useState(!settled);
  const wasSettled = useRef(settled);
  useEffect(() => {
    if (settled === wasSettled.current) return;
    wasSettled.current = settled;
    if (!settled) {
      setExpanded(true);
      return;
    }
    const t = window.setTimeout(() => setExpanded(false), 1200);
    return () => window.clearTimeout(t);
  }, [settled]);
  const bodyId = `meal-body-${meal.id}`;

  const markMeal = () => {
    if (!onAction) return;
    if (done) onAction({ kind: 'unmark', body: { date, itemType: 'meal', refId: meal.id } });
    else onAction({ kind: 'mark', body: { date, itemType: 'meal', refId: meal.id, status: 'done', optionId: option?.id ?? null } });
  };

  return (
    <article
      className={cn(
        'overflow-hidden rounded-3xl border bg-card shadow-[0_1px_3px_rgb(47_58_74/0.06)] transition-all duration-300',
        done && 'border-primary/30 shadow-[0_8px_24px_-14px_rgb(var(--primary-rgb)/0.45)]',
        skipped && 'opacity-80',
      )}
      aria-label={meal.name}
    >
      <header className={cn('flex items-center gap-3 p-4 pb-3', done && 'bg-gradient-to-r from-secondary to-card')}>
        <span aria-hidden className={cn('grid size-11 shrink-0 place-items-center rounded-full', look.tone)}>
          <look.icon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-bold leading-tight [overflow-wrap:anywhere]">{meal.name}</h3>
          <p className="text-xs leading-snug text-muted-foreground">
            {[meal.scheduledTime, MEAL_TYPES[meal.mealType]?.label !== meal.name ? MEAL_TYPES[meal.mealType]?.label : null].filter(Boolean).join(' · ')}
            {total.energyKcal > 0 && (
              <>
                {meal.scheduledTime ? ' · ' : ''}
                <span className="font-semibold text-foreground tabular-nums">
                  {eaten && !done ? `${formatNumber(eaten.energyKcal, 0)} de ` : ''}
                  {formatNumber(total.energyKcal, 0)} kcal
                </span>
              </>
            )}
          </p>
          {total.energyKcal > 0 && <p className="text-[11px] text-muted-foreground tabular-nums">{macroLine(total)}</p>}
        </div>
        {canMark && (
          <MealMenu>
            {!done && meal.options.length > 1 && (
              <MenuItem onClick={() => onAction!({ kind: 'mark', body: { date, itemType: 'meal', refId: meal.id, status: 'done', optionId: null } })}>
                <Utensils className="size-4 text-muted-foreground" /> Comí otra cosa parecida
              </MenuItem>
            )}
            {!skipped && (
              <MenuItem onClick={() => onAction!({ kind: 'mark', body: { date, itemType: 'meal', refId: meal.id, status: 'skipped' } })}>
                <X className="size-4 text-muted-foreground" /> No lo comí
              </MenuItem>
            )}
            {(meal.entry || meal.checkedItems.length > 0) && (
              <MenuItem onClick={() => onAction!({ kind: 'unmark', body: { date, itemType: 'meal', refId: meal.id } })}>
                <RotateCcw className="size-4 text-muted-foreground" /> Deshacer
              </MenuItem>
            )}
          </MealMenu>
        )}
        <CheckButton
          size="lg"
          checked={done}
          skipped={skipped}
          label={done ? `Desmarcar ${meal.name}` : `Marcar todo ${meal.name}`}
          disabled={!canMark}
          onClick={canMark ? markMeal : undefined}
        />
      </header>

      {!expanded ? (
        <button
          type="button"
          aria-expanded={false}
          aria-controls={bodyId}
          onClick={() => setExpanded(true)}
          className="flex min-h-11 w-full items-center gap-2 border-t px-4 py-2 text-left text-xs font-semibold text-secondary-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span className="min-w-0 flex-1 truncate">
            {skipped
              ? 'Marcaste que no lo comiste'
              : option && meal.entry?.optionId
                ? `Comiste: ${meal.options.length > 1 ? option.label : `${rows.length} ${rows.length === 1 ? 'alimento' : 'alimentos'}`}`
                : 'Comiste otra cosa parecida'}
          </span>
          <span className="shrink-0 text-muted-foreground">Ver</span>
          <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </button>
      ) : (
      <div id={bodyId} className="animate-enter space-y-2 px-3 pb-3">
        {meal.options.length > 1 && !done && (
          <div className="flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label={`Opciones de ${meal.name}`}>
            {meal.options.map((o) => (
              <button
                key={o.id}
                type="button"
                role="tab"
                aria-selected={o.id === option?.id}
                onClick={() => setOptionId(o.id)}
                className={cn(
                  'shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  o.id === option?.id ? 'bg-ink text-ink-foreground ring-1 ring-primary/30' : 'bg-muted text-muted-foreground hover:text-foreground',
                )}
              >
                {o.label}
                {o.totals.energyKcal > 0 && <span className="ml-1 font-medium opacity-70 tabular-nums">{formatNumber(o.totals.energyKcal, 0)}</span>}
              </button>
            ))}
          </div>
        )}
        {done && meal.options.length > 1 && (
          <p className="px-2 text-xs font-medium text-secondary-foreground">{option && meal.entry!.optionId ? `Comiste: ${option.label}` : 'Comiste otra cosa parecida'}</p>
        )}

        {items.length > 0 && !(done && !meal.entry!.optionId) && (
          <ul className="space-y-1" key={option?.id}>
            {rows.map((r) => {
              const checked = rowChecked(r);
              return (
                <FoodRow
                  key={r.item.id}
                  item={r.item}
                  checked={checked}
                  editable={canMark}
                  onToggle={() => {
                    // Una fila con varias líneas iguales las marca o desmarca todas.
                    for (const id of r.ids) if (isChecked(id) === checked) onAction?.({ kind: 'food', body: { date, mealId: meal.id, itemId: id, checked: !checked } });
                  }}
                />
              );
            })}
          </ul>
        )}
        {!items.length && exchanges && <p className="rounded-2xl bg-muted/70 px-3 py-2 text-sm text-muted-foreground">Intercambios: {exchanges}</p>}
        {meal.instructions && <p className="px-2 text-sm text-muted-foreground">{meal.instructions}</p>}
        {meal.entry?.note && <p className="px-2 text-sm italic text-muted-foreground">“{meal.entry.note}”</p>}

        {rows.length > 1 && !skipped && (
          <div className="flex items-center gap-2 px-2 pt-1">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div
                className="progress-motion h-full rounded-full bg-primary transition-[width] duration-[600ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{ width: `${(checkedCount / rows.length) * 100}%` }}
              />
            </div>
            <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
              {checkedCount} de {rows.length}
            </span>
          </div>
        )}
        {skipped && (
          <p className="flex items-center gap-2 px-2 text-sm text-muted-foreground">
            <X aria-hidden className="size-4" /> Marcaste que no lo comiste.
          </p>
        )}
        {settled && (
          <button
            type="button"
            aria-expanded
            aria-controls={bodyId}
            onClick={() => setExpanded(false)}
            className="flex min-h-11 w-full items-center justify-center gap-1 rounded-2xl text-xs font-semibold text-muted-foreground hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Ocultar <ChevronUp aria-hidden className="size-4" />
          </button>
        )}
      </div>
      )}
    </article>
  );
}

// -----------------------------------------------------------------------------
// El día completo
// -----------------------------------------------------------------------------

/** Celebra cuando una comida o el día quedan completos (solo por lo que marcó la persona). */
function useCelebrations(day: ChecklistDay) {
  const prev = useRef<{ date: string; done: Set<string> } | null>(null);
  useEffect(() => {
    const done = new Set(day.meals.filter((m) => m.entry?.status === 'done').map((m) => m.id));
    const before = prev.current;
    prev.current = { date: day.date, done };
    if (!before || before.date !== day.date || !day.editable) return;
    // Si una comida dejó de estar cumplida, el aviso de antes ya no vale.
    if ([...before.done].some((id) => !done.has(id))) dismissCelebration();
    const fresh = day.meals.filter((m) => done.has(m.id) && !before.done.has(m.id));
    if (!fresh.length) return;
    if (done.size === day.meals.length && day.meals.length > 1) {
      celebrate({ title: '¡Cumpliste todas tus comidas!', description: 'Así se arma un gran día.', big: true });
    } else {
      celebrate({ title: `${fresh[0]!.name} listo`, description: 'Ya se sumó a tu día.' });
    }
  }, [day]);
}

export function DietDayView({
  day,
  weekDays,
  onSelectDate,
  onAction,
  error,
}: {
  day: ChecklistDay;
  weekDays: readonly AdherenceDay[] | undefined;
  onSelectDate: (d: string) => void;
  onAction: (a: ChecklistAction) => void;
  error?: unknown;
}) {
  const nut = useMemo(() => dayNutrition(day), [day]);
  const editable = day.editable;
  const others = day.otherMedications ?? [];
  useCelebrations(day);

  return (
    <div className="space-y-4">
      <DayHero day={day} nut={nut} week={<WeekStrip date={day.date} today={day.today} days={weekDays} onSelect={onSelectDate} />} />
      {error instanceof ApiError && <Alert>{error.message}</Alert>}
      {!day.plan && (
        <Alert tone="info">{day.nextPlanFrom ? `Tu plan empieza el ${formatDate(day.nextPlanFrom)}.` : 'No tenés un plan alimenticio vigente este día.'}</Alert>
      )}
      {!editable && day.date < day.today && day.plan && <p className="px-1 text-sm text-muted-foreground">Este día ya no se puede cambiar.</p>}
      {!editable && day.date > day.today && <p className="px-1 text-sm text-muted-foreground">Podés marcar este día cuando llegue.</p>}

      <div className="stagger space-y-3">
        {day.meals.map((m) => (
          <DietMealCard key={`${day.date}:${m.id}`} meal={m} date={day.date} editable={editable} onAction={onAction} />
        ))}
      </div>

      {(day.supplements.length > 0 || others.length > 0) && (
        <section className="rounded-3xl border bg-card p-4 shadow-[0_1px_3px_rgb(47_58_74/0.06)]" aria-label="Medicamentos y suplementos">
          <h3 className="flex items-center gap-2 text-base font-bold">
            <span className="grid size-9 place-items-center rounded-2xl bg-violet-soft text-violet-soft-foreground">
              <Pill aria-hidden className="size-4" />
            </span>
            Medicamentos y suplementos
          </h3>
          {day.supplements.length > 0 && (
            <ul className="mt-1 divide-y text-sm">
              {day.supplements.map((s) => (
                <SupplementRow key={s.id} s={s} date={day.date} editable={editable} busy={false} onAction={onAction} />
              ))}
            </ul>
          )}
          {others.length > 0 && (
            <div className={cn('text-sm', day.supplements.length > 0 && 'mt-2 border-t pt-2')}>
              {day.supplements.length > 0 && <p className="pb-1 text-xs font-semibold text-muted-foreground">También tenés anotado</p>}
              <ul className="divide-y">
                {others.map((m) => {
                  const detail = [...new Set([m.dose, m.frequency, m.timingNote, m.daysOfWeek ? `Va: ${daysLabel(m.daysOfWeek)}` : null].filter(Boolean))].join(' · ');
                  return (
                    <li key={m.id} className="flex items-center gap-3 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">
                          {m.name}
                          <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                            {m.kind === 'medication' ? 'Medicamento' : 'Suplemento'}
                          </span>
                        </p>
                        {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>
      )}

      {(day.plan || day.water.totalMl > 0 || editable) && <WaterCard day={day} editable={editable} busy={false} onAction={onAction} className="rounded-3xl shadow-[0_1px_3px_rgb(47_58_74/0.06)]" />}
      {day.plan?.notes && <p className="rounded-3xl border bg-card p-4 text-sm text-muted-foreground">{day.plan.notes}</p>}
    </div>
  );
}

/** Botón para bajar en PDF la dieta o la rutina (D163): abre la hoja en otra pestaña. */
export function PdfButton({ to, label }: { to: string; label: string }) {
  return (
    <a
      href={to}
      target="_blank"
      rel="noopener"
      aria-label={label}
      className="mt-1 inline-flex shrink-0 items-center gap-1.5 rounded-full bg-card px-3 py-2 text-xs font-semibold text-primary shadow-sm ring-1 ring-border hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <FileDown aria-hidden className="size-4" /> PDF
    </a>
  );
}
