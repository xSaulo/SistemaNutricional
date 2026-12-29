import { z } from 'zod';
import { isRealDate } from '../dates';
import { type Nutrients, sumNutrients, ZERO_NUTRIENTS } from '../formulas/nutrition';
import type { MealPlanItem, MealPlanMeal, MealPlanSupplement } from './nutrition';
import type { Medication } from './records';

/**
 * Checklist diario del cliente (lo que marca en el portal) y adherencia
 * (el resumen por día que ve el profesional).
 */

/** Días hacia atrás que el cliente puede completar, además de hoy. */
export const CHECKLIST_BACKFILL_DAYS = 2;
/** Rango máximo de la consulta de adherencia, en días. */
export const ADHERENCE_MAX_RANGE_DAYS = 366;

export const CHECKLIST_ITEM_TYPES = ['meal', 'supplement'] as const;
export type ChecklistItemType = (typeof CHECKLIST_ITEM_TYPES)[number];
export const CHECKLIST_STATUSES = ['done', 'skipped'] as const;
export type ChecklistStatus = (typeof CHECKLIST_STATUSES)[number];

const dateField = z.string({ error: 'Indicá la fecha.' }).refine(isRealDate, { error: 'La fecha no es válida.' });
const uuidField = (message: string) => z.uuid({ error: message });

export const checklistDayQuerySchema = z.object({ date: dateField.optional() });
export type ChecklistDayQuery = z.infer<typeof checklistDayQuerySchema>;

export const checklistMarkSchema = z
  .object({
    date: dateField,
    itemType: z.enum(CHECKLIST_ITEM_TYPES, { error: 'Indicá qué estás marcando.' }),
    refId: uuidField('Indicá la comida o el suplemento.'),
    status: z.enum(CHECKLIST_STATUSES, { error: 'Indicá si lo cumpliste.' }).default('done'),
    optionId: uuidField('La opción no es válida.').nullable().optional(),
    note: z
      .string()
      .trim()
      .max(500, { error: 'La nota es demasiado larga.' })
      .transform((v) => (v === '' ? null : v))
      .nullable()
      .optional(),
  })
  .refine((v) => v.itemType === 'meal' || !v.optionId, { error: 'Solo las comidas tienen opciones.', path: ['optionId'] });
export type ChecklistMark = z.infer<typeof checklistMarkSchema>;

export const checklistUnmarkSchema = z.object({
  date: dateField,
  itemType: z.enum(CHECKLIST_ITEM_TYPES, { error: 'Indicá qué estás desmarcando.' }),
  refId: uuidField('Indicá la comida o el suplemento.'),
});
export type ChecklistUnmark = z.infer<typeof checklistUnmarkSchema>;

/**
 * Check de un alimento de una comida (D163). Al marcar todos los alimentos de
 * una opción, la comida queda cumplida con esa opción; al desmarcar uno de una
 * comida cumplida, la comida vuelve a quedar pendiente con los demás marcados.
 */
export const checklistFoodSchema = z.object({
  date: dateField,
  mealId: uuidField('Indicá la comida.'),
  itemId: uuidField('Indicá el alimento.'),
  checked: z.boolean({ error: 'Indicá si lo comiste.' }),
});
export type ChecklistFood = z.infer<typeof checklistFoodSchema>;

export const WATER_STEP_ML = 250;
export const waterInputSchema = z.object({
  date: dateField,
  quantityMl: z
    .number({ error: 'Escribí la cantidad en mililitros.' })
    .int({ error: 'Escribí un número entero de mililitros.' })
    .min(50, { error: 'Registrá al menos 50 ml.' })
    .max(3000, { error: 'Registrá como máximo 3000 ml a la vez.' }),
});
export type WaterInput = z.infer<typeof waterInputSchema>;

export const adherenceQuerySchema = z
  .object({ from: dateField, to: dateField })
  .refine((v) => v.from <= v.to, { error: 'La fecha inicial va antes que la final.', path: ['from'] });
export type AdherenceQuery = z.infer<typeof adherenceQuerySchema>;

export interface ChecklistEntry {
  status: ChecklistStatus;
  optionId: string | null;
  note: string | null;
  recordedAt: string;
}

export interface ChecklistMeal extends Pick<MealPlanMeal, 'id' | 'name' | 'mealType' | 'scheduledTime' | 'instructions' | 'exchanges' | 'exchangeTotals' | 'options'> {
  entry: ChecklistEntry | null;
  /** Alimentos marcados uno por uno (ids de las líneas del plan), mientras la comida no está cumplida (D163). */
  checkedItems: string[];
}

/** Un suplemento o medicamento de «Medicamentos y suplementos» que va ese día (D156). */
export interface ChecklistSupplement extends Pick<MealPlanSupplement, 'id' | 'name' | 'dose' | 'timingNote' | 'scheduledTime'> {
  kind: 'medication' | 'supplement';
  entry: ChecklistEntry | null;
}

export interface WaterEntry {
  id: string;
  quantityMl: number;
  recordedAt: string;
}

/** Resumen de un día (lo que guarda daily_adherence). */
export interface AdherenceDay {
  day: string;
  mealPlanId: string | null;
  mealsPlanned: number;
  mealsDone: number;
  supplementsPlanned: number;
  supplementsDone: number;
  waterGoalMl: number;
  waterMl: number;
  /** Rutina de entrenamiento que cubría el día. */
  routineId: string | null;
  /** Sesiones que tocaban ese día según la rutina (las libres no cuentan). */
  workoutsPlanned: number;
  /** Sesiones registradas como completas o incompletas ese día. */
  workoutsDone: number;
  /** De 0 a 100; null si ese día no había nada planificado. */
  scorePct: number | null;
  /** El cliente registró algo ese día. */
  recorded: boolean;
  /** Es hoy (el día todavía no termina). */
  isToday: boolean;
}

export interface ChecklistDay {
  date: string;
  today: string;
  /** El cliente puede marcar ese día (hoy y los días permitidos hacia atrás). */
  editable: boolean;
  /** Plan del día, con sus metas de energía y macronutrientes (las que el profesional haya puesto). */
  plan: {
    id: string;
    title: string;
    version: number;
    notes: string | null;
    energyKcal: number | null;
    proteinG: number | null;
    carbsG: number | null;
    fatG: number | null;
  } | null;
  /** Si no hay plan ese día pero ya hay uno publicado que empieza después. */
  nextPlanFrom: string | null;
  meals: ChecklistMeal[];
  supplements: ChecklistSupplement[];
  /**
   * Medicamentos y suplementos activos que no van en el checklist ese día
   * (sin días, o con días que no tocan hoy): se muestran como lista (D163).
   */
  otherMedications: Array<Pick<Medication, 'id' | 'kind' | 'name' | 'dose' | 'frequency' | 'timingNote' | 'daysOfWeek'>>;
  water: { goalMl: number; totalMl: number; entries: WaterEntry[] };
  summary: AdherenceDay;
}

export interface AdherenceReport {
  from: string;
  to: string;
  today: string;
  formula: string;
  days: AdherenceDay[];
  /** Promedio de los días ya terminados con algo planificado; null si no hay ninguno. */
  averagePct: number | null;
  /** Días terminados con algo planificado (base del promedio). */
  daysCounted: number;
}

// -----------------------------------------------------------------------------
// Calorías y macronutrientes del día (D163)
// -----------------------------------------------------------------------------

export type NutrientKey = keyof Nutrients;
export const NUTRIENT_KEYS: readonly NutrientKey[] = ['energyKcal', 'proteinG', 'carbsG', 'fatG'];

/** Lo que aporta un tiempo de comida y de dónde sale el número. */
export interface MealNutrition {
  n: Nutrients;
  /**
   * option: la opción marcada (o la única que hay); first_option: la primera
   * opción, porque no se dijo cuál; exchanges: los intercambios del tiempo;
   * none: el plan no trae datos para calcular.
   */
  source: 'option' | 'first_option' | 'exchanges' | 'none';
}

export interface DayNutrition {
  /** Hay datos para mostrar calorías: metas del plan o alimentos con valores. */
  available: boolean;
  /** Meta de cada valor: la del plan o, si no la puso, lo que suma el plan del día; null si no hay ninguna. */
  goal: Record<NutrientKey, number | null>;
  /** De dónde sale la meta de energía. */
  goalSource: 'plan' | 'estimate' | null;
  /** Lo que suman los tiempos cumplidos y los alimentos marcados uno por uno. */
  eaten: Nutrients;
  /** Algún cumplido se calculó aproximado (sin opción elegida o con intercambios). */
  eatenApprox: boolean;
  /** Lo que aporta cada tiempo de comida, por id. */
  meals: Record<string, MealNutrition>;
}

const hasEnergy = (n: Nutrients | null | undefined): n is Nutrients => !!n && n.energyKcal > 0;

/** Las líneas del plan marcadas una por una en una comida todavía sin cumplir. */
export function checkedItemsOf(meal: Pick<ChecklistMeal, 'options' | 'checkedItems'>): MealPlanItem[] {
  const ids = new Set(meal.checkedItems ?? []);
  if (!ids.size) return [];
  return meal.options.flatMap((o) => o.items.filter((i) => ids.has(i.id)));
}

/**
 * Aporte de un tiempo de comida. Si se marcó con una opción, esa; si se marcó
 * sin opción («otra cosa parecida»), los intercambios o la primera opción; si
 * no está marcado, la opción única, los intercambios o la primera opción.
 */
export function mealNutrition(meal: Pick<ChecklistMeal, 'options' | 'exchangeTotals' | 'entry'>): MealNutrition {
  const chosen = meal.entry?.optionId ? meal.options.find((o) => o.id === meal.entry!.optionId) : undefined;
  if (chosen) return { n: chosen.totals, source: 'option' };
  if (meal.options.length === 1 && !meal.entry && hasEnergy(meal.options[0]!.totals)) return { n: meal.options[0]!.totals, source: 'option' };
  if (hasEnergy(meal.exchangeTotals)) return { n: meal.exchangeTotals, source: 'exchanges' };
  const first = meal.options[0];
  if (first && hasEnergy(first.totals)) return { n: first.totals, source: meal.options.length === 1 && !meal.entry ? 'option' : 'first_option' };
  return { n: ZERO_NUTRIENTS, source: 'none' };
}

/**
 * Calorías y macronutrientes de un día del checklist: lo que el cliente marcó
 * como cumplido frente a la meta del plan. Si el plan no trae meta, se usa lo
 * que suma el plan de ese día. Los tiempos marcados como no cumplidos no suman.
 */
export function dayNutrition(day: Pick<ChecklistDay, 'plan' | 'meals'>): DayNutrition {
  const meals: Record<string, MealNutrition> = {};
  for (const m of day.meals) meals[m.id] = mealNutrition(m);
  const planned = sumNutrients(day.meals.map((m) => meals[m.id]!.n));
  const done = day.meals.filter((m) => m.entry?.status === 'done');
  const partial = day.meals.filter((m) => !m.entry && (m.checkedItems?.length ?? 0) > 0);
  const eaten = sumNutrients([...done.map((m) => meals[m.id]!.n), ...partial.flatMap((m) => checkedItemsOf(m))]);
  const eatenApprox = done.some((m) => meals[m.id]!.source !== 'option');

  const goal = {} as Record<NutrientKey, number | null>;
  for (const k of NUTRIENT_KEYS) {
    const target = day.plan?.[k] ?? null;
    goal[k] = target != null && target > 0 ? target : planned[k] > 0 ? planned[k] : null;
  }
  const planTarget = day.plan?.energyKcal != null && day.plan.energyKcal > 0;
  const goalSource = planTarget ? 'plan' : goal.energyKcal != null ? 'estimate' : null;
  return { available: !!day.plan && goal.energyKcal != null, goal, goalSource, eaten, eatenApprox, meals };
}
