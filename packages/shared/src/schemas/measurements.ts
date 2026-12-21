import { z } from 'zod';
import { isRealDate } from '../dates';
import type { BmrFormula } from '../formulas/body';

/** Mediciones antropométricas, de composición corporal y signos vitales. */

export const METRIC_CATEGORIES = {
  anthropometry: 'Peso y talla',
  circumference: 'Circunferencias',
  skinfold: 'Pliegues cutáneos',
  diameter: 'Diámetros',
  body_composition: 'Composición corporal (equipo)',
  vital: 'Signos vitales',
  biochemical: 'Bioquímicos',
  performance: 'Rendimiento',
  energy: 'Gasto energético',
} as const;
export type MetricCategory = keyof typeof METRIC_CATEGORIES;

export interface MetricDefinition {
  id: string;
  code: string;
  name: string;
  category: MetricCategory;
  unit: string;
  decimals: number;
  minValue: number | null;
  maxValue: number | null;
  isCalculated: boolean;
  formulaCode: string | null;
  displayOrder: number;
  isPlatform: boolean;
}

const measuredAt = z
  .string({ error: 'Indicá la fecha y hora.' })
  .trim()
  .refine((v) => !Number.isNaN(Date.parse(v)), { error: 'La fecha no es válida.' })
  .refine((v) => Date.parse(v) <= Date.now() + 24 * 3600_000, { error: 'La medición no puede estar en el futuro.' });

/** Valor de una medida: número o texto del formulario (acepta coma decimal). Vacío = no se midió. */
const metricValue = z.union([z.number(), z.string().trim()]).transform((v, ctx) => {
  if (v === '') return undefined;
  const n = typeof v === 'number' ? v : Number(v.replace(',', '.'));
  if (!Number.isFinite(n)) {
    ctx.addIssue({ code: 'custom', message: 'Escribí un número.' });
    return z.NEVER;
  }
  return n;
});

export const measurementInputSchema = z.object({
  measuredAt,
  notes: z
    .string()
    .trim()
    .max(4000, { error: 'Es demasiado largo.' })
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional(),
  consultationId: z.uuid().nullable().optional(),
  /** Solo medidas tomadas; los indicadores los calcula la API. */
  values: z.record(z.string().regex(/^[a-z][a-z0-9_]{0,59}$/), metricValue).default({}),
  bmrFormula: z.enum(['mifflin_st_jeor', 'harris_benedict']).optional(),
  customFields: z.record(z.string(), z.unknown()).optional(),
});
export type MeasurementInput = z.infer<typeof measurementInputSchema>;
export const measurementUpdateSchema = measurementInputSchema.partial();
export type MeasurementUpdate = z.infer<typeof measurementUpdateSchema>;

export const measurementListQuerySchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
export type MeasurementListQuery = z.infer<typeof measurementListQuerySchema>;

export interface MeasurementValue {
  code: string;
  value: number;
  isCalculated: boolean;
  formulaCode: string | null;
}

export interface MeasurementSession {
  id: string;
  measuredAt: string;
  source: 'manual' | 'device_report' | 'client_self';
  notes: string | null;
  consultationId: string | null;
  formulaSetVersion: string;
  bmrFormula: BmrFormula | null;
  values: MeasurementValue[];
  /** Cálculos que no se hicieron y por qué (solo en la respuesta al guardar). */
  skipped?: Array<{ code: string; reason: string }>;
  usedFallbackHeight?: boolean;
  customFields: Record<string, unknown>;
  professionalName: string | null;
  createdAt: string;
}

export const seriesQuerySchema = z.object({
  metrics: z
    .string({ error: 'Indicá las métricas.' })
    .transform((v) => [
      ...new Set(
        v
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ])
    .refine((list) => list.length >= 1 && list.length <= 6, { error: 'Pedí de 1 a 6 métricas.' }),
  from: z.string().refine(isRealDate, { error: 'La fecha no es válida.' }).optional(),
});
export type SeriesQuery = z.infer<typeof seriesQuerySchema>;

export interface MetricSeries {
  code: string;
  points: Array<{ measuredAt: string; value: number }>;
}

/** Último valor conocido de cada métrica del cliente (resumen de la ficha). */
export interface LatestMetricValue {
  code: string;
  value: number;
  measuredAt: string;
  formulaCode: string | null;
}

/**
 * Nombre de una medida con su unidad entre paréntesis: «Peso (kg)». Sin unidad
 * («Índice cintura-cadera») o con la unidad ya en el nombre («Grasa visceral
 * (nivel)») queda solo el nombre. Si el nombre ya termina en paréntesis, la
 * unidad entra en el mismo: «Grasa corporal (equipo, %)».
 */
export function metricLabel(def: { name: string; unit: string | null | undefined }): string {
  const unit = def.unit?.trim();
  if (!unit || def.name.endsWith(`(${unit})`)) return def.name;
  // «Grasa corporal (equipo)» con «%» queda «Grasa corporal (equipo, %)», sin dos paréntesis seguidos.
  if (def.name.endsWith(')')) return `${def.name.slice(0, -1)}, ${unit})`;
  return `${def.name} (${unit})`;
}
