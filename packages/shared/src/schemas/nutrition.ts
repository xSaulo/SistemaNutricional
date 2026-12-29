import { z } from 'zod';
import { isRealDate } from '../dates';
import type { Nutrients } from '../formulas/nutrition';
import { ALLERGENS, type Allergen } from './records';

/**
 * Alimentos, grupos de intercambio y planes alimenticios (con sus plantillas).
 */

// -----------------------------------------------------------------------------
// Ayudas
// -----------------------------------------------------------------------------

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: 'Es demasiado largo.' })
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

const requiredText = (max: number, message: string) =>
  z.string({ error: message }).trim().min(1, { error: message }).max(max, { error: 'Es demasiado largo.' });

/** Número que llega como número o como texto de un formulario (acepta coma decimal). */
const optionalNumber = (min: number, max: number) =>
  z
    .union([z.number(), z.string().trim()])
    .nullable()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined) return undefined;
      if (v === null || v === '') return null;
      const n = typeof v === 'number' ? v : Number(v.replace(',', '.'));
      if (!Number.isFinite(n) || n < min || n > max) {
        ctx.addIssue({ code: 'custom', message: `Debe estar entre ${min} y ${max}.` });
        return z.NEVER;
      }
      return n;
    });

const requiredNumber = (min: number, max: number, message = 'Escribí un número.') =>
  optionalNumber(min, max).refine((v) => v != null, { error: message }) as unknown as z.ZodType<number, unknown>;

const isoDate = () =>
  z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()
    .refine((v) => v == null || isRealDate(v), { error: 'La fecha no es válida.' });

/** Hora "HH:MM" (24 horas). */
const timeOfDay = () =>
  z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()
    .refine((v) => v == null || /^([01]\d|2[0-3]):[0-5]\d$/.test(v), { error: 'Escribí la hora como 07:30.' });

const daysOfWeek = () => z.number({ error: 'Elegí al menos un día.' }).int().min(1, { error: 'Elegí al menos un día.' }).max(127).default(127);

// -----------------------------------------------------------------------------
// Grupos de intercambio
// -----------------------------------------------------------------------------

/**
 * Grupos del sistema de intercambios, con los valores de las listas de la ADA
 * (D62): los lácteos y las proteínas van separados por su grasa. Los códigos
 * `dairy` y `protein` se conservan para los planes ya guardados.
 */
export const FOOD_GROUP_CODES = [
  'starch',
  'vegetable',
  'fruit',
  'dairy',
  'dairy_reduced',
  'dairy_whole',
  'protein_lean',
  'protein',
  'protein_high',
  'fat',
  'sugar',
] as const;
export type FoodGroupCode = (typeof FOOD_GROUP_CODES)[number];

export const FOOD_GROUP_LABELS: Record<FoodGroupCode, string> = {
  starch: 'Harinas',
  vegetable: 'Vegetales',
  fruit: 'Frutas',
  dairy: 'Lácteos descremados',
  dairy_reduced: 'Lácteos semidescremados',
  dairy_whole: 'Lácteos enteros',
  protein_lean: 'Proteínas magras',
  protein: 'Proteínas semigrasas',
  protein_high: 'Proteínas grasas',
  fat: 'Grasas',
  sugar: 'Azúcares y dulces',
};

export interface FoodGroup {
  id: string;
  code: string;
  name: string;
  exchangeKcal: number | null;
  exchangeProteinG: number | null;
  exchangeCarbsG: number | null;
  exchangeFatG: number | null;
  sortOrder: number;
  /** De la plataforma (no propio de la organización). */
  isPlatform: boolean;
}

/** La organización ajusta el valor de un intercambio a la tabla que usa. */
export const foodGroupUpdateSchema = z.object({
  exchangeKcal: optionalNumber(0, 2000),
  exchangeProteinG: optionalNumber(0, 200),
  exchangeCarbsG: optionalNumber(0, 200),
  exchangeFatG: optionalNumber(0, 200),
});
export type FoodGroupUpdate = z.infer<typeof foodGroupUpdateSchema>;

// -----------------------------------------------------------------------------
// Alimentos
// -----------------------------------------------------------------------------

const allergenCode = z.enum(Object.keys(ALLERGENS) as [Allergen, ...Allergen[]], { error: 'Ese alérgeno no existe.' });

export const foodPortionInputSchema = z.object({
  /** Al editar: la medida que ya existía. */
  id: z.uuid().optional(),
  name: requiredText(80, 'Escribí la medida, por ejemplo 1 taza.'),
  grams: requiredNumber(0.1, 5000, 'Escribí los gramos.'),
  isDefault: z.boolean().optional(),
});
export type FoodPortionInput = z.infer<typeof foodPortionInputSchema>;

export const foodInputSchema = z.object({
  name: requiredText(160, 'Escribí el nombre.'),
  groupCode: z.enum(FOOD_GROUP_CODES).nullable().optional(),
  brand: optionalText(120),
  kcal100g: optionalNumber(0, 1000),
  protein100g: optionalNumber(0, 100),
  carbs100g: optionalNumber(0, 100),
  fat100g: optionalNumber(0, 100),
  fiber100g: optionalNumber(0, 100),
  sugar100g: optionalNumber(0, 100),
  sodiumMg100g: optionalNumber(0, 50000),
  allergenCodes: z.array(allergenCode).max(20).optional(),
  portions: z.array(foodPortionInputSchema).max(20, { error: 'Son demasiadas medidas.' }).optional(),
  isActive: z.boolean().optional(),
});
export type FoodInput = z.infer<typeof foodInputSchema>;
export const foodUpdateSchema = foodInputSchema.partial();
export type FoodUpdate = z.infer<typeof foodUpdateSchema>;

export const foodListQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  group: z.enum(FOOD_GROUP_CODES).optional(),
  /** "own": solo los alimentos propios de la organización. */
  scope: z.enum(['all', 'own']).default('all'),
  includeInactive: z
    .enum(['1', '0', 'true', 'false'])
    .optional()
    .transform((v) => v === '1' || v === 'true'),
  /** Alimentos puntuales, separados por coma (por ejemplo, los de un plan). Ignora el cursor. */
  ids: z
    .string()
    .max(100 * 37)
    .optional()
    .transform((v, ctx) => {
      if (!v) return undefined;
      const list = [
        ...new Set(
          v
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean),
        ),
      ];
      if (list.length > 100 || list.some((x) => !z.uuid().safeParse(x).success)) {
        ctx.addIssue({ code: 'custom', message: 'La lista de alimentos no es válida.' });
        return z.NEVER;
      }
      return list;
    }),
  cursor: z.string().max(400).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type FoodListQuery = z.infer<typeof foodListQuerySchema>;

export interface FoodPortion {
  id: string;
  name: string;
  grams: number;
  isDefault: boolean;
}

export interface Food {
  id: string;
  name: string;
  groupCode: string | null;
  brand: string | null;
  source: string;
  kcal100g: number | null;
  protein100g: number | null;
  carbs100g: number | null;
  fat100g: number | null;
  fiber100g: number | null;
  sugar100g: number | null;
  sodiumMg100g: number | null;
  allergenCodes: Allergen[];
  portions: FoodPortion[];
  isActive: boolean;
  /** De la base de la plataforma: no se edita, se copia. */
  isPlatform: boolean;
}

// -----------------------------------------------------------------------------
// Planes alimenticios
// -----------------------------------------------------------------------------

export const MEAL_TYPES = {
  breakfast: { label: 'Desayuno', time: '07:00' },
  morning_snack: { label: 'Merienda de la mañana', time: '10:00' },
  lunch: { label: 'Almuerzo', time: '12:30' },
  afternoon_snack: { label: 'Merienda de la tarde', time: '15:30' },
  dinner: { label: 'Cena', time: '19:00' },
  evening_snack: { label: 'Merienda de la noche', time: '21:00' },
  pre_workout: { label: 'Antes de entrenar', time: null },
  post_workout: { label: 'Después de entrenar', time: null },
  other: { label: 'Otro', time: null },
} as const satisfies Record<string, { label: string; time: string | null }>;
export type MealType = keyof typeof MEAL_TYPES;
const MEAL_TYPE_KEYS = Object.keys(MEAL_TYPES) as [MealType, ...MealType[]];

export const PLAN_TYPES = {
  exchanges: 'Por intercambios',
  menu: 'Menú con alimentos',
  mixed: 'Intercambios y menú',
} as const;
export type PlanType = keyof typeof PLAN_TYPES;

export const PLAN_STATUS_LABELS = {
  draft: 'Borrador',
  active: 'Vigente',
  archived: 'Archivado',
} as const;
export type PlanStatus = keyof typeof PLAN_STATUS_LABELS;

/** Unidad de una línea: gramos, mililitros o una medida casera del alimento. */
export const ITEM_UNITS = ['g', 'ml', 'portion'] as const;
export type ItemUnit = (typeof ITEM_UNITS)[number];

export const mealPlanItemInputSchema = z
  .object({
    foodId: z.uuid({ error: 'Elegí un alimento.' }).nullable().optional(),
    portionId: z.uuid().nullable().optional(),
    /** Texto libre ("ensalada verde al gusto") o una aclaración del alimento. */
    description: optionalText(240),
    quantity: optionalNumber(0.01, 10000),
    unit: z.enum(ITEM_UNITS).nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (!v.foodId && !v.description) ctx.addIssue({ code: 'custom', path: ['foodId'], message: 'Elegí un alimento o escribí una descripción.' });
    if (v.foodId && v.quantity == null) ctx.addIssue({ code: 'custom', path: ['quantity'], message: 'Escribí la cantidad.' });
    if (v.foodId && !v.unit) ctx.addIssue({ code: 'custom', path: ['unit'], message: 'Elegí la unidad.' });
    if (v.unit === 'portion' && !v.portionId) ctx.addIssue({ code: 'custom', path: ['portionId'], message: 'Elegí la medida.' });
  });
export type MealPlanItemInput = z.infer<typeof mealPlanItemInputSchema>;

export const mealPlanOptionInputSchema = z.object({
  label: requiredText(80, 'Escribí el nombre de la opción.'),
  notes: optionalText(1000),
  items: z.array(mealPlanItemInputSchema).max(30, { error: 'Son demasiados alimentos para una opción.' }).default([]),
});
export type MealPlanOptionInput = z.infer<typeof mealPlanOptionInputSchema>;

export const mealPlanMealInputSchema = z.object({
  mealType: z.enum(MEAL_TYPE_KEYS, { error: 'Elegí el tiempo de comida.' }),
  name: requiredText(80, 'Escribí el nombre del tiempo de comida.'),
  scheduledTime: timeOfDay(),
  daysOfWeek: daysOfWeek(),
  /** Porciones por grupo: {"starch": 2, "protein": 1.5}. */
  exchanges: z
    .partialRecord(z.enum(FOOD_GROUP_CODES), z.number().min(0).max(30))
    .default({})
    .transform((r) => Object.fromEntries(Object.entries(r).filter(([, v]) => v > 0)) as Partial<Record<FoodGroupCode, number>>),
  instructions: optionalText(2000),
  options: z.array(mealPlanOptionInputSchema).max(10, { error: 'Son demasiadas opciones.' }).default([]),
});
export type MealPlanMealInput = z.infer<typeof mealPlanMealInputSchema>;

export const mealPlanSupplementInputSchema = z.object({
  name: requiredText(120, 'Escribí el suplemento.'),
  dose: optionalText(120),
  timingNote: optionalText(200),
  scheduledTime: timeOfDay(),
  daysOfWeek: daysOfWeek(),
});
export type MealPlanSupplementInput = z.infer<typeof mealPlanSupplementInputSchema>;

/** Todo el contenido de un borrador o una plantilla; se guarda completo. */
export const mealPlanContentSchema = z
  .object({
    title: requiredText(120, 'Escribí el nombre del plan.'),
    planType: z.enum(['exchanges', 'menu', 'mixed']).default('mixed'),
    validFrom: isoDate(),
    validTo: isoDate(),
    energyKcal: optionalNumber(300, 10000),
    proteinG: optionalNumber(0, 1000),
    carbsG: optionalNumber(0, 2000),
    fatG: optionalNumber(0, 1000),
    waterGoalMl: optionalNumber(0, 10000),
    notes: optionalText(4000),
    meals: z.array(mealPlanMealInputSchema).max(12, { error: 'Son demasiados tiempos de comida.' }).default([]),
    supplements: z.array(mealPlanSupplementInputSchema).max(20, { error: 'Son demasiados suplementos.' }).default([]),
  })
  .refine((v) => !v.validFrom || !v.validTo || v.validTo >= v.validFrom, { path: ['validTo'], error: 'Debe ser después del inicio.' });
export type MealPlanContent = z.infer<typeof mealPlanContentSchema>;

/** Plan nuevo: vacío o copiado de una plantilla o de un plan anterior. */
export const mealPlanCreateSchema = z.object({
  title: optionalText(120),
  fromId: z.uuid().nullable().optional(),
});
export type MealPlanCreate = z.infer<typeof mealPlanCreateSchema>;

export const saveAsTemplateSchema = z.object({ title: requiredText(120, 'Escribí el nombre de la plantilla.') });
export type SaveAsTemplateInput = z.infer<typeof saveAsTemplateSchema>;

export const templateListQuerySchema = z.object({
  archived: z
    .enum(['1', '0', 'true', 'false'])
    .optional()
    .transform((v) => v === '1' || v === 'true'),
});
export type TemplateListQuery = z.infer<typeof templateListQuerySchema>;

export interface MealPlanSummary {
  id: string;
  clientId: string | null;
  isTemplate: boolean;
  title: string;
  status: PlanStatus;
  planType: PlanType;
  version: number;
  validFrom: string | null;
  validTo: string | null;
  energyKcal: number | null;
  basedOnPlanId: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MealPlanItem {
  id: string;
  foodId: string | null;
  foodName: string | null;
  /** Grupo de intercambio del alimento (para su ícono en el portal, D163). */
  foodGroup?: FoodGroupCode | null;
  portionId: string | null;
  portionName: string | null;
  description: string | null;
  quantity: number | null;
  unit: ItemUnit | null;
  grams: number | null;
  energyKcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  /** Alérgenos del alimento al momento de leer el plan. */
  allergenCodes: Allergen[];
}

export interface MealPlanOption {
  id: string;
  label: string;
  notes: string | null;
  items: MealPlanItem[];
  totals: Nutrients;
}

export interface MealPlanMeal {
  id: string;
  mealType: MealType;
  name: string;
  scheduledTime: string | null;
  daysOfWeek: number;
  exchanges: Partial<Record<FoodGroupCode, number>>;
  /** Aporte de los intercambios con los valores de grupo de la organización. */
  exchangeTotals: Nutrients;
  instructions: string | null;
  options: MealPlanOption[];
}

export interface MealPlanSupplement {
  id: string;
  name: string;
  dose: string | null;
  timingNote: string | null;
  scheduledTime: string | null;
  daysOfWeek: number;
}

/** Un medicamento o suplemento como sale junto al plan (vista y PDF). */
export interface PlanMedicationLine {
  id: string;
  kind: 'medication' | 'supplement';
  name: string;
  dose: string | null;
  frequency: string | null;
  timingNote: string | null;
  scheduledTime: string | null;
  /** Días en que va en el checklist; null = sin días (solo anotado). */
  daysOfWeek: number | null;
}

/** Plan vigente del cliente en su portal, para bajarlo en PDF (D163). */
export interface PortalMealPlan {
  plan: MealPlan | null;
  /** Medicamentos y suplementos activos del cliente, con o sin días, que salen con el plan (D156, D163). */
  supplements: PlanMedicationLine[];
}

/** Un alimento del plan que choca con una alergia, intolerancia o restricción del cliente. */
export interface AllergenWarning {
  allergen: Allergen;
  foodName: string;
  mealName: string;
  optionLabel: string;
}

export interface MealPlan extends MealPlanSummary {
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  waterGoalMl: number | null;
  notes: string | null;
  meals: MealPlanMeal[];
  supplements: MealPlanSupplement[];
  /** Estimado del día: intercambios de cada tiempo y, aparte, la primera opción de cada tiempo. */
  estimates: { exchanges: Nutrients; firstOptions: Nutrients };
  warnings: AllergenWarning[];
}
