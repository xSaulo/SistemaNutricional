import { z } from 'zod';
import { isRealDate } from '../dates';
import type { MealPlanMeal, MealPlanSupplement } from './nutrition';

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

export interface ChecklistMeal extends Pick<MealPlanMeal, 'id' | 'name' | 'mealType' | 'scheduledTime' | 'instructions' | 'exchanges' | 'options'> {
  entry: ChecklistEntry | null;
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
  plan: { id: string; title: string; version: number; notes: string | null } | null;
  /** Si no hay plan ese día pero ya hay uno publicado que empieza después. */
  nextPlanFrom: string | null;
  meals: ChecklistMeal[];
  supplements: ChecklistSupplement[];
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
