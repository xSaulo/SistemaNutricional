import {
  ALLERGENS,
  FOOD_GROUP_LABELS,
  type FoodGroupCode,
  macroDistribution,
  type MealPlan,
  type MealPlanItem,
  type MealPlanSupplement,
  type Medication,
  type Nutrients,
  PLAN_TYPES,
  WEEKDAY_BITS,
} from '@sn/shared';
import { Alert } from '@/components/ui/alert';
import { formatDate, formatNumber } from '@/lib/format';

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
  return Object.entries(exchanges)
    .filter(([, v]) => (v ?? 0) > 0)
    .map(([code, v]) => `${formatNumber(v!, 1)} ${(FOOD_GROUP_LABELS[code as FoodGroupCode] ?? code).toLowerCase()}`)
    .join(', ');
}

/** "1 taza de arroz blanco cocido (158 g)". */
export function itemLabel(i: Pick<MealPlanItem, 'foodName' | 'description' | 'quantity' | 'unit' | 'portionName' | 'grams'>): string {
  if (!i.foodName) return i.description ?? '';
  const q = i.quantity != null ? formatNumber(i.quantity, 2) : '';
  let text: string;
  if (i.unit === 'portion' && i.portionName) text = `${q} × ${i.portionName} de ${i.foodName.toLowerCase()}`;
  else if (i.unit === 'g' || i.unit === 'ml') text = `${q} ${i.unit} de ${i.foodName.toLowerCase()}`;
  else text = i.foodName;
  if (i.unit === 'portion' && i.grams != null) text += ` (${formatNumber(i.grams, 0)} g)`;
  if (i.description) text += `. ${i.description}`;
  return text;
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

/** Metas del plan y estimado del día, con el reparto de la energía. */
export function PlanTargets({ plan }: { plan: MealPlan }) {
  const targets: Array<[string, string]> = [];
  if (plan.energyKcal != null) targets.push(['Energía', `${formatNumber(plan.energyKcal, 0)} kcal`]);
  if (plan.proteinG != null) targets.push(['Proteína', `${formatNumber(plan.proteinG, 0)} g`]);
  if (plan.carbsG != null) targets.push(['Carbohidratos', `${formatNumber(plan.carbsG, 0)} g`]);
  if (plan.fatG != null) targets.push(['Grasa', `${formatNumber(plan.fatG, 0)} g`]);
  if (plan.waterGoalMl != null) targets.push(['Agua', `${formatNumber(plan.waterGoalMl / 1000, 1)} L`]);
  const est = plan.planType === 'menu' ? plan.estimates.firstOptions : plan.estimates.exchanges;
  const dist = macroDistribution(est);
  return (
    <div className="space-y-2">
      {targets.length > 0 && (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {targets.map(([label, value]) => (
            <div key={label} className="rounded-md bg-muted px-3 py-2">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {est.energyKcal > 0 && (
        <p className="text-sm text-muted-foreground">
          Estimado del día ({plan.planType === 'menu' ? 'primera opción de cada tiempo' : 'por intercambios'}): <NutrientsLine n={est} />
          {dist && ` (proteína ${dist.protein} %, carbohidratos ${dist.carbs} %, grasa ${dist.fat} %)`}
        </p>
      )}
    </div>
  );
}

type SupplementLine = Pick<MealPlanSupplement, 'id' | 'name' | 'dose' | 'timingNote' | 'scheduledTime' | 'daysOfWeek'>;

/** Lo de «Medicamentos y suplementos» que va en el checklist: es lo que sale con el plan (D155). */
export function checklistMedications(meds: readonly Medication[] | undefined): SupplementLine[] {
  return (meds ?? []).filter((m): m is Medication & { daysOfWeek: number } => m.isActive && m.daysOfWeek != null);
}

/**
 * El plan completo para leer o imprimir. En el plan de un cliente los
 * suplementos vienen de «Medicamentos y suplementos» (`supplements`); sin ese
 * dato se muestran los que guardaba el plan (plantillas y versiones viejas).
 */
export function PlanView({ plan, showNutrients = true, supplements }: { plan: MealPlan; showNutrients?: boolean; supplements?: readonly SupplementLine[] }) {
  const lines = supplements ?? plan.supplements;
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        {PLAN_TYPES[plan.planType]}
        {plan.validFrom && ` · desde el ${formatDate(plan.validFrom)}`}
        {plan.validTo && ` hasta el ${formatDate(plan.validTo)}`}
      </p>
      <PlanTargets plan={plan} />
      {plan.notes && <p className="whitespace-pre-line rounded-md border px-3 py-2 text-sm">{plan.notes}</p>}
      {plan.meals.map((m) => (
        <section key={m.id} className="break-inside-avoid space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b pb-1">
            <h3 className="font-semibold">
              {m.name}
              {m.scheduledTime && <span className="font-normal text-muted-foreground"> · {m.scheduledTime}</span>}
            </h3>
            <span className="text-xs text-muted-foreground">{daysLabel(m.daysOfWeek)}</span>
          </div>
          {Object.keys(m.exchanges).length > 0 && (
            <p className="text-sm">
              <span className="font-medium">Intercambios: </span>
              {exchangesLabel(m.exchanges)}
              {showNutrients && m.exchangeTotals.energyKcal > 0 && (
                <span className="text-muted-foreground"> ({formatNumber(m.exchangeTotals.energyKcal, 0)} kcal)</span>
              )}
            </p>
          )}
          {m.instructions && <p className="whitespace-pre-line text-sm">{m.instructions}</p>}
          <div className="grid gap-2 sm:grid-cols-2">
            {m.options.map((o) => (
              <div key={o.id} className="break-inside-avoid rounded-md border px-3 py-2">
                <p className="text-sm font-medium">{o.label}</p>
                <ul className="mt-1 space-y-0.5 text-sm">
                  {o.items.map((i) => (
                    <li key={i.id}>{itemLabel(i)}</li>
                  ))}
                </ul>
                {o.notes && <p className="mt-1 text-xs text-muted-foreground">{o.notes}</p>}
                {showNutrients && o.totals.energyKcal > 0 && <NutrientsLine n={o.totals} className="mt-1 block text-xs text-muted-foreground" />}
              </div>
            ))}
          </div>
        </section>
      ))}
      {lines.length > 0 && (
        <section className="break-inside-avoid space-y-1">
          <h3 className="border-b pb-1 font-semibold">{supplements ? 'Suplementos y medicamentos' : 'Suplementos'}</h3>
          <ul className="space-y-0.5 text-sm">
            {lines.map((s) => (
              <li key={s.id}>
                <span className="font-medium">{s.name}</span>
                {s.dose && `, ${s.dose}`}
                {s.timingNote && `, ${s.timingNote}`}
                {s.scheduledTime && ` (${s.scheduledTime})`}
                {s.daysOfWeek !== 127 && ` · ${daysLabel(s.daysOfWeek)}`}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
