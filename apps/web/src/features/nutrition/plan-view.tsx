import {
  ALLERGENS,
  FOOD_GROUP_LABELS,
  type FoodGroupCode,
  macroDistribution,
  type MealPlan,
  type MealPlanMeal,
  type MealPlanOption,
  type MealPlanSupplement,
  type Medication,
  type MealType,
  type Nutrients,
  PLAN_TYPES,
  WEEKDAY_BITS,
} from '@sn/shared';
import {
  Apple,
  CalendarDays,
  Clock,
  Cookie,
  Droplets,
  Dumbbell,
  Flame,
  Moon,
  MoonStar,
  NotebookPen,
  Pill,
  Sunrise,
  Utensils,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import type React from 'react';
import { Alert } from '@/components/ui/alert';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { itemParts, mergeItems } from './portion-text';

export { itemLabel } from './portion-text';

const DAY_LETTERS = ['L', 'K', 'M', 'J', 'V', 'S', 'D'];

/** "Todos los días" o las letras de los días marcados. */
export function daysLabel(mask: number): string {
  if (mask === 127) return 'Todos los días';
  if (mask === 31) return 'De lunes a viernes';
  if (mask === 96) return 'Fines de semana';
  return WEEKDAY_BITS.map((bit, i) => (mask & bit ? DAY_LETTERS[i] : null))
    .filter(Boolean)
    .join(' ');
}

/** "2 harinas, 1 proteína". */
export function exchangesLabel(exchanges: Partial<Record<FoodGroupCode, number>>): string {
  return exchangeList(exchanges).join(', ');
}

/** Nombre de un solo intercambio: «1 harina», no «1 harinas». */
const ONE_EXCHANGE: Record<FoodGroupCode, string> = {
  starch: 'harina',
  vegetable: 'vegetal',
  fruit: 'fruta',
  dairy: 'lácteo descremado',
  dairy_reduced: 'lácteo semidescremado',
  dairy_whole: 'lácteo entero',
  protein_lean: 'proteína magra',
  protein: 'proteína semigrasa',
  protein_high: 'proteína grasa',
  fat: 'grasa',
  sugar: 'azúcar o dulce',
};

function exchangeList(exchanges: Partial<Record<FoodGroupCode, number>>): string[] {
  return Object.entries(exchanges)
    .filter(([, v]) => (v ?? 0) > 0)
    .map(([code, v]) => {
      const c = code as FoodGroupCode;
      const name = v! <= 1 && ONE_EXCHANGE[c] ? ONE_EXCHANGE[c] : (FOOD_GROUP_LABELS[c] ?? code).toLowerCase();
      return `${formatNumber(v!, 1)} ${name}`;
    });
}

export function NutrientsLine({ n, className = '' }: { n: Nutrients; className?: string }) {
  return (
    <span className={className}>
      {formatNumber(n.energyKcal, 0)} kcal · P {formatNumber(n.proteinG, 1)} g · C {formatNumber(n.carbsG, 1)} g · G {formatNumber(n.fatG, 1)} g
    </span>
  );
}

export function WarningsAlert({ warnings }: { warnings: MealPlan['warnings'] }) {
  if (!warnings.length) return null;
  return (
    <Alert>
      <p className="font-medium">El plan tiene alimentos que chocan con el expediente del cliente:</p>
      <ul className="mt-1 list-disc pl-5">
        {warnings.map((w, i) => (
          <li key={i}>
            {w.foodName} ({ALLERGENS[w.allergen].toLowerCase()}) en {w.mealName}, {w.optionLabel.toLowerCase()}
          </li>
        ))}
      </ul>
    </Alert>
  );
}

// -----------------------------------------------------------------------------
// Aspecto de cada tiempo de comida y de los macronutrientes
// -----------------------------------------------------------------------------

/** Ícono y color suave de cada tiempo de comida (solo variables del tema). */
export const MEAL_LOOK: Record<MealType, { icon: LucideIcon; tone: string }> = {
  breakfast: { icon: Sunrise, tone: 'bg-warning-soft text-warning-soft-foreground' },
  morning_snack: { icon: Apple, tone: 'bg-accent-soft text-accent-soft-foreground' },
  lunch: { icon: UtensilsCrossed, tone: 'bg-secondary text-secondary-foreground' },
  afternoon_snack: { icon: Cookie, tone: 'bg-info-soft text-info-soft-foreground' },
  dinner: { icon: Moon, tone: 'bg-violet-soft text-violet-soft-foreground' },
  evening_snack: { icon: MoonStar, tone: 'bg-violet-soft text-violet-soft-foreground' },
  pre_workout: { icon: Dumbbell, tone: 'bg-info-soft text-info-soft-foreground' },
  post_workout: { icon: Dumbbell, tone: 'bg-accent-soft text-accent-soft-foreground' },
  other: { icon: Utensils, tone: 'bg-muted text-muted-foreground' },
};

const MACROS = [
  { key: 'proteinG', short: 'P', label: 'Proteína', bar: 'bg-info-soft-foreground', dot: 'bg-info-soft-foreground' },
  { key: 'carbsG', short: 'C', label: 'Carbohidratos', bar: 'bg-warning-soft-foreground', dot: 'bg-warning-soft-foreground' },
  { key: 'fatG', short: 'G', label: 'Grasa', bar: 'bg-violet-soft-foreground', dot: 'bg-violet-soft-foreground' },
] as const;

/** Para que las barras de color salgan al imprimir. */
const keepColors = { printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' } as const;

/** Estimado del día que se muestra: la primera opción de cada tiempo o los intercambios. */
function dayEstimate(plan: MealPlan): { n: Nutrients; source: string } {
  const byMenu = { n: plan.estimates.firstOptions, source: 'con la primera opción de cada tiempo' };
  const byExchanges = { n: plan.estimates.exchanges, source: 'por intercambios' };
  if (plan.planType === 'menu') return byMenu;
  if (plan.planType === 'exchanges') return byExchanges;
  return plan.estimates.exchanges.energyKcal > 0 ? byExchanges : byMenu;
}

/** Barra apilada con el reparto de la energía entre proteína, carbohidratos y grasa. */
function MacroSplit({ n, className }: { n: Pick<Nutrients, 'proteinG' | 'carbsG' | 'fatG'>; className?: string }) {
  const dist = macroDistribution(n);
  if (!dist) return null;
  const parts = [dist.protein, dist.carbs, dist.fat];
  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex h-2.5 overflow-hidden rounded-full border bg-muted" style={keepColors} role="img" aria-label={`Proteína ${dist.protein} %, carbohidratos ${dist.carbs} %, grasa ${dist.fat} %`}>
        {MACROS.map((m, i) => (
          <span key={m.key} className={m.bar} style={{ width: `${parts[i]}%` }} />
        ))}
      </div>
      <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
        {MACROS.map((m, i) => (
          <span key={m.key} className="inline-flex items-center gap-1">
            <span className={cn('size-2 rounded-full', m.dot)} style={keepColors} aria-hidden />
            {m.label} {parts[i]} %
          </span>
        ))}
      </p>
    </div>
  );
}

/** Pastillas «P 6,9 g · C 10,3 g · G 21,4 g». */
function MacroPills({ n, className }: { n: Nutrients; className?: string }) {
  return (
    <span className={cn('flex flex-wrap gap-1', className)}>
      {MACROS.map((m) => (
        <span key={m.key} className="inline-flex items-center gap-1 rounded-full border px-1.5 py-px text-[11px] text-muted-foreground tabular-nums">
          <span className={cn('size-1.5 rounded-full', m.dot)} style={keepColors} aria-hidden />
          <span className="sr-only">{m.label}</span>
          <span aria-hidden>{m.short}</span> {formatNumber(n[m.key], 1)} g
        </span>
      ))}
    </span>
  );
}

// -----------------------------------------------------------------------------
// Resumen del día
// -----------------------------------------------------------------------------

/** Metas del plan frente al estimado del día, con el reparto de la energía. */
export function DaySummary({ plan, print = false }: { plan: MealPlan; print?: boolean }) {
  const est = dayEstimate(plan);
  const hasEst = est.n.energyKcal > 0;
  const hasTargets = plan.energyKcal != null || plan.proteinG != null || plan.carbsG != null || plan.fatG != null || plan.waterGoalMl != null;
  if (!hasEst && !hasTargets) return null;

  const tiles: Array<{ label: string; value: number | null; target: number | null; unit: string; dot?: string }> = [
    { label: 'Proteína', value: hasEst ? est.n.proteinG : null, target: plan.proteinG, unit: 'g', dot: MACROS[0].dot },
    { label: 'Carbohidratos', value: hasEst ? est.n.carbsG : null, target: plan.carbsG, unit: 'g', dot: MACROS[1].dot },
    { label: 'Grasa', value: hasEst ? est.n.fatG : null, target: plan.fatG, unit: 'g', dot: MACROS[2].dot },
  ];
  const kcal = hasEst ? est.n.energyKcal : plan.energyKcal;
  const share = plan.energyKcal && hasEst ? Math.min(100, Math.round((est.n.energyKcal / plan.energyKcal) * 100)) : null;

  return (
    <section aria-label="Resumen del día" className={cn('grid gap-3 rounded-2xl border bg-card p-4', print ? 'grid-cols-[auto_1fr_auto] items-center gap-4 px-3 py-2' : 'md:grid-cols-[minmax(12rem,1fr)_2fr_minmax(9rem,auto)]')}>
      <div className="flex items-center gap-3">
        <span className={cn('flex shrink-0 items-center justify-center rounded-full bg-secondary text-primary', print ? 'size-9' : 'size-11')} style={keepColors} aria-hidden>
          <Flame className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{hasEst ? 'Energía del día' : 'Meta de energía'}</p>
          {kcal != null && (
            <p className={cn('leading-tight font-bold tabular-nums', print ? 'text-xl' : 'text-2xl')}>
              {formatNumber(kcal, 0)} <span className="text-sm font-medium text-muted-foreground">kcal</span>
            </p>
          )}
          {hasEst && plan.energyKcal != null && (
            <p className="text-xs text-muted-foreground">
              Meta {formatNumber(plan.energyKcal, 0)} kcal{share != null && ` · ${share} %`}
            </p>
          )}
        </div>
      </div>

      <div className={print ? 'space-y-1' : 'space-y-2'}>
        <div className="grid grid-cols-3 gap-2">
          {tiles.map((t) => (
            <div key={t.label} className="rounded-xl bg-muted/60 px-3 py-2 print:border print:bg-transparent print:py-1">
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className={cn('size-2 rounded-full', t.dot)} style={keepColors} aria-hidden />
                {t.label}
              </p>
              <p className="font-semibold tabular-nums">
                {t.value != null ? `${formatNumber(t.value, 0)} g` : t.target != null ? `${formatNumber(t.target, 0)} g` : '—'}
              </p>
              {t.value != null && t.target != null && <p className="text-[11px] text-muted-foreground">Meta {formatNumber(t.target, 0)} g</p>}
            </div>
          ))}
        </div>
        {hasEst && <MacroSplit n={est.n} />}
      </div>

      <div className="flex flex-col justify-center gap-1 text-sm">
        {plan.waterGoalMl != null && (
          <p className="flex items-center gap-2">
            <Droplets className="size-4 text-info-soft-foreground" aria-hidden />
            <span>
              Agua <span className="font-semibold">{formatNumber(plan.waterGoalMl / 1000, 1)} L</span>
            </span>
          </p>
        )}
        {hasEst && <p className="text-xs text-muted-foreground">Estimado {est.source}.</p>}
      </div>
    </section>
  );
}

// -----------------------------------------------------------------------------
// Tiempos de comida
// -----------------------------------------------------------------------------

function OptionCard({ option, showNutrients, print, wide }: { option: MealPlanOption; showNutrients: boolean; print: boolean; wide: boolean }) {
  const items = mergeItems(option.items);
  return (
    <div className={cn('h-full break-inside-avoid rounded-xl border bg-card', print ? 'px-2 py-1.5' : 'p-3')}>
      <div className={cn('flex items-start justify-between gap-2', print ? 'mb-0.5' : 'mb-1.5')}>
        <p className={cn('font-semibold', print ? 'text-[11px]' : 'text-sm')}>{option.label}</p>
        {showNutrients && option.totals.energyKcal > 0 && (
          <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold text-secondary-foreground tabular-nums print:border print:px-1.5 print:py-0 print:text-[10px]">
            {formatNumber(option.totals.energyKcal, 0)} kcal
          </span>
        )}
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin alimentos indicados.</p>
      ) : (
        <ul className={cn(!print && 'divide-y', wide && (print ? 'columns-2 gap-6' : 'lg:columns-2 lg:gap-8'))}>
          {items.map((i) => {
            const p = itemParts(i);
            const detail = [p.measure, p.grams != null ? `${formatNumber(p.grams, 0)} g` : null].filter(Boolean).join(' · ');
            const kcal = showNutrients && i.energyKcal != null && i.energyKcal > 0 ? `${formatNumber(i.energyKcal, 0)} kcal` : null;
            if (print)
              return (
                <li key={i.id} className="flex break-inside-avoid items-baseline justify-between gap-2 text-[10.5px] leading-[1.35]">
                  <span className="min-w-0">
                    <span className="font-medium">{p.food}</span>
                    {detail && <span className="text-muted-foreground"> · {detail}</span>}
                    {p.note && <span className="text-muted-foreground italic"> · {p.note}</span>}
                  </span>
                  {kcal && <span className="shrink-0 text-muted-foreground tabular-nums">{kcal}</span>}
                </li>
              );
            return (
              <li key={i.id} className="flex break-inside-avoid items-start justify-between gap-2 py-1.5">
                <div className="min-w-0">
                  <p className="text-sm leading-snug font-medium">{p.food}</p>
                  {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
                  {p.note && <p className="text-xs text-muted-foreground italic">{p.note}</p>}
                </div>
                {kcal && <span className="shrink-0 pt-0.5 text-xs text-muted-foreground tabular-nums">{kcal}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {option.notes && (
        <p className={cn('rounded-lg bg-muted/60 px-2 py-1 whitespace-pre-line print:border print:bg-transparent', print ? 'mt-1 text-[10px]' : 'mt-1.5 text-xs')}>{option.notes}</p>
      )}
      {showNutrients && option.totals.energyKcal > 0 && !print && <MacroPills n={option.totals} className="mt-2" />}
      {showNutrients && option.totals.energyKcal > 0 && print && (
        <p className="mt-0.5 border-t pt-0.5 text-[10px] text-muted-foreground tabular-nums">
          Proteína {formatNumber(option.totals.proteinG, 1)} g · Carbohidratos {formatNumber(option.totals.carbsG, 1)} g · Grasa {formatNumber(option.totals.fatG, 1)} g
        </p>
      )}
    </div>
  );
}

/** Cabeza de la fila de un tiempo de comida: ícono, hora, días e intercambios. */
function MealHead({ meal, showNutrients, print }: { meal: MealPlanMeal; showNutrients: boolean; print: boolean }) {
  const look = MEAL_LOOK[meal.mealType] ?? MEAL_LOOK.other;
  const Icon = look.icon;
  const exchanges = exchangeList(meal.exchanges);
  return (
    <div className={cn('flex min-w-0 flex-col', print ? 'gap-1' : 'gap-1.5')}>
      <div className="flex items-start gap-2.5">
        <span className={cn('flex shrink-0 items-center justify-center rounded-full', look.tone, print ? 'size-7' : 'size-10')} style={keepColors} aria-hidden>
          <Icon className={print ? 'size-3.5' : 'size-5'} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className={cn('leading-tight font-semibold', print ? 'text-[13px]' : 'text-base')}>{meal.name}</h3>
          <p className={cn('flex flex-wrap items-center gap-x-2.5 text-muted-foreground', print ? 'text-[10px]' : 'text-xs')}>
            {meal.scheduledTime && (
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3" aria-hidden />
                {meal.scheduledTime}
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="size-3" aria-hidden />
              {daysLabel(meal.daysOfWeek)}
            </span>
          </p>
        </div>
      </div>
      {exchanges.length > 0 && (
        <div className={print ? 'space-y-0' : 'space-y-1'}>
          <p className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
            Intercambios
            {showNutrients && meal.exchangeTotals.energyKcal > 0 && <span className="normal-case"> · {formatNumber(meal.exchangeTotals.energyKcal, 0)} kcal</span>}
          </p>
          {print ? (
            <p className="text-[10px] leading-snug">{exchanges.join(' · ')}</p>
          ) : (
            <p className="flex flex-wrap gap-1">
              {exchanges.map((x) => (
                <span key={x} className="rounded-full border bg-card px-2 py-0.5 text-xs">
                  {x}
                </span>
              ))}
            </p>
          )}
        </div>
      )}
      {meal.instructions && <p className={cn('whitespace-pre-line text-muted-foreground', print ? 'text-[10px]' : 'text-xs')}>{meal.instructions}</p>}
    </div>
  );
}

/**
 * Una fila por tiempo de comida: a la izquierda el tiempo, a la derecha sus
 * opciones lado a lado, como una tabla. Las columnas de opciones son las
 * mismas en todas las filas para que el plan se lea parejo.
 */
function MealRow({ meal, columns, showNutrients, print }: { meal: MealPlanMeal; columns: number; showNutrients: boolean; print: boolean }) {
  const gridCols = print
    ? { gridTemplateColumns: `50mm repeat(${columns}, minmax(0, 1fr))` }
    : ({ '--plan-cols': `repeat(${columns}, minmax(0, 1fr))` } as React.CSSProperties);
  return (
    <section
      className={cn(
        'grid break-inside-avoid gap-2 rounded-2xl border bg-muted/40 print:bg-transparent',
        print ? 'p-2' : 'gap-3 p-3 lg:grid-cols-[13rem_var(--plan-cols)]',
      )}
      style={gridCols}
    >
      <MealHead meal={meal} showNutrients={showNutrients} print={print} />
      {meal.options.length === 0 ? (
        <p className="self-center text-sm text-muted-foreground">Sin opciones de menú.</p>
      ) : (
        <div className={cn('grid gap-2', !print && 'sm:grid-cols-2 lg:contents')} style={print ? { display: 'contents' } : undefined}>
          {meal.options.map((o) => (
            <OptionCard key={o.id} option={o} showNutrients={showNutrients} print={print} wide={columns === 1} />
          ))}
        </div>
      )}
    </section>
  );
}

/** Columnas de opciones de la tabla: las del tiempo con más opciones (en pantalla, hasta 3 por fila). */
export function optionColumns(plan: Pick<MealPlan, 'meals'>, max: number): number {
  return Math.max(1, Math.min(max, Math.max(0, ...plan.meals.map((m) => m.options.length))));
}

/**
 * El plan completo para leer o imprimir: resumen del día, indicaciones y una
 * fila por tiempo de comida con sus opciones lado a lado (en el celular, una
 * debajo de la otra).
 */
export function PlanView({
  plan,
  showNutrients = true,
  print = false,
  supplements,
}: {
  plan: MealPlan;
  showNutrients?: boolean;
  print?: boolean;
  /** Suplementos que se muestran en lugar de los que guarda el plan (por ejemplo, los de «Medicamentos y suplementos»). */
  supplements?: readonly SupplementLine[];
}) {
  const lines = supplements ?? plan.supplements;
  const columns = optionColumns(plan, print ? 4 : 3);
  return (
    <div className={cn(print ? 'space-y-2' : 'space-y-4')}>
      {!print && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
          <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">{PLAN_TYPES[plan.planType]}</span>
          <span>
            {plan.meals.length} {plan.meals.length === 1 ? 'tiempo de comida' : 'tiempos de comida'}
          </span>
        </p>
      )}
      {showNutrients && <DaySummary plan={plan} print={print} />}
      {plan.notes && (
        <div className={cn('flex gap-2.5 rounded-2xl border border-l-4 border-l-primary bg-card', print ? 'px-3 py-1.5 text-[11px]' : 'px-3 py-2.5 text-sm')}>
          <NotebookPen className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Indicaciones generales</p>
            <p className="whitespace-pre-line">{plan.notes}</p>
          </div>
        </div>
      )}
      {plan.meals.length === 0 ? (
        <p className="text-sm text-muted-foreground">Este plan no tiene tiempos de comida.</p>
      ) : (
        <div className={cn(print ? 'space-y-1.5' : 'space-y-3')}>
          {plan.meals.map((m) => (
            <MealRow key={m.id} meal={m} columns={columns} showNutrients={showNutrients} print={print} />
          ))}
        </div>
      )}
      {lines.length > 0 && <SupplementsList items={lines} title={supplements ? 'Medicamentos y suplementos' : 'Suplementos'} print={print} />}
    </div>
  );
}

/** Un suplemento de una plantilla o un medicamento o suplemento del cliente (con o sin días). */
export type SupplementLine = Pick<MealPlanSupplement, 'id' | 'name' | 'dose' | 'timingNote' | 'scheduledTime'> & {
  daysOfWeek: number | null;
  kind?: 'medication' | 'supplement';
  frequency?: string | null;
};

/**
 * Lo de «Medicamentos y suplementos» que sale con el plan: todo lo activo,
 * con o sin días (D156; desde D163 también los que no van en el checklist).
 */
export function checklistMedications(meds: readonly Medication[] | undefined): SupplementLine[] {
  return (meds ?? []).filter((m) => m.isActive);
}

function SupplementsList({ items, title, print }: { items: readonly SupplementLine[]; title: string; print: boolean }) {
  return (
    <section className={cn('break-inside-avoid space-y-2 rounded-2xl border bg-card', print ? 'p-2' : 'p-3')}>
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Pill className="size-4 text-primary" aria-hidden /> {title}
      </h3>
      <ul className={cn('grid gap-2', print ? 'grid-cols-3 gap-1.5' : 'sm:grid-cols-2 lg:grid-cols-3')}>
        {items.map((s) => {
          const when = [
            ...new Set(
              [
                s.dose,
                s.frequency,
                s.timingNote,
                s.scheduledTime,
                s.daysOfWeek == null ? null : s.daysOfWeek === 127 ? 'Todos los días' : daysLabel(s.daysOfWeek),
              ].filter(Boolean),
            ),
          ].join(' · ');
          return (
            <li key={s.id} className={cn('break-inside-avoid rounded-xl border px-3', print ? 'py-1 text-[11px] leading-snug' : 'py-1.5 text-sm')}>
              <p>
                <span className="font-semibold">{s.name}</span>
                {s.kind && <span className="text-muted-foreground"> · {s.kind === 'medication' ? 'Medicamento' : 'Suplemento'}</span>}
              </p>
              {when && <p className="text-muted-foreground">{when}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
