import { z } from 'zod';
import { isRealDate } from '../dates';
import { daysBetween } from '../formulas/adherence';
import type { ClientSummary } from './clients';
import { clientListQuerySchema } from './clients';
import type { MetricSeries } from './measurements';
import type { QuestionnaireResponseStatus, QuestionType } from './questionnaire';

/**
 * Reportes de avance (fase 2, entrega 4): el de un cliente en un rango de
 * fechas y el resumen de todos los clientes. Se arman con lo que ya guardan
 * las mediciones, el cumplimiento diario y el cuestionario semanal; no tienen
 * tablas propias.
 */

/** Rango máximo del reporte de un cliente, en días (el mismo de la adherencia). */
export const REPORT_MAX_RANGE_DAYS = 366;

/** Métricas que compara el reporte, en este orden; salen solo las que tienen datos. */
export const REPORT_METRICS = [
  'weight',
  'bmi',
  'body_fat_pct',
  'body_fat_pct_skinfolds',
  'muscle_mass_kg',
  'lean_mass_kg',
  'fat_mass_kg',
  'waist',
  'hip',
  'waist_hip_ratio',
  'visceral_fat_level',
] as const;

/** Las que además llevan gráfico. */
export const REPORT_CHART_METRICS = ['weight', 'body_fat_pct', 'body_fat_pct_skinfolds', 'waist'] as const;

/** Tipos de pregunta que se pueden promediar y graficar. */
export const REPORT_QUESTION_TYPES: readonly QuestionType[] = ['scale', 'number'];

const dateField = z.string({ error: 'Indicá la fecha.' }).refine(isRealDate, { error: 'La fecha no es válida.' });

/**
 * Rango del reporte de un cliente. Con `from` y `to` es ese rango; sin
 * fechas, los últimos `days` días hasta hoy en la zona de la organización
 * (con `to` solo, los `days` días que terminan ese día).
 */
export const progressReportQuerySchema = z
  .object({
    from: dateField.optional(),
    to: dateField.optional(),
    days: z.coerce.number().int().min(1).max(REPORT_MAX_RANGE_DAYS).default(30),
  })
  .refine((v) => !v.from || !!v.to, { error: 'Indicá también la fecha final.', path: ['to'] })
  .refine((v) => !v.from || !v.to || v.from <= v.to, { error: 'La fecha inicial va antes que la final.', path: ['from'] })
  .refine((v) => !v.from || !v.to || daysBetween(v.from, v.to) + 1 <= REPORT_MAX_RANGE_DAYS, {
    error: `El reporte cubre como máximo ${REPORT_MAX_RANGE_DAYS} días.`,
    path: ['from'],
  });
export type ProgressReportQuery = z.infer<typeof progressReportQuerySchema>;

export interface MetricPoint {
  value: number;
  measuredAt: string;
}

/** Una métrica al inicio y al final del rango. */
export interface MetricChange {
  code: string;
  name: string;
  unit: string;
  decimals: number;
  /** El último valor del día de inicio o antes; si no hay, el primero dentro del rango. */
  start: MetricPoint | null;
  /** El último valor dentro del rango. */
  end: MetricPoint | null;
  /** end − start, solo si son mediciones distintas. */
  change: number | null;
}

export interface AdherenceWeek {
  /** Lunes de la semana. */
  weekStart: string;
  /** Días de la semana que caen dentro del rango y ya terminaron. */
  days: number;
  /** Días con algo planificado (base del promedio). */
  daysCounted: number;
  averagePct: number | null;
  mealsPlanned: number;
  mealsDone: number;
  supplementsPlanned: number;
  supplementsDone: number;
  workoutsPlanned: number;
  workoutsDone: number;
  waterGoalMl: number;
  waterMl: number;
}

export interface ReportQuestion {
  key: string;
  prompt: string;
  questionType: QuestionType;
  scaleMin: number | null;
  scaleMax: number | null;
  /** Promedio de las semanas contestadas. */
  average: number | null;
  first: number | null;
  last: number | null;
}

export interface ReportQuestionnaireWeek {
  periodStart: string;
  status: QuestionnaireResponseStatus;
  /** Por llave de pregunta; solo las numéricas. */
  answers: Record<string, number | null>;
}

export interface ProgressReport {
  client: { id: string; firstName: string; lastName: string };
  from: string;
  to: string;
  /** Hoy en la zona horaria de la organización (los días que no han terminado no cuentan). */
  today: string;
  generatedAt: string;
  /** null = quien consulta no tiene permiso para esa parte. */
  measurements: { metrics: MetricChange[]; series: MetricSeries[]; sessions: number } | null;
  adherence: {
    formula: string;
    averagePct: number | null;
    daysCounted: number;
    weeks: AdherenceWeek[];
    totals: Omit<AdherenceWeek, 'weekStart'>;
  } | null;
  questionnaire: {
    questions: ReportQuestion[];
    weeks: ReportQuestionnaireWeek[];
    submitted: number;
    total: number;
  } | null;
}

// -----------------------------------------------------------------------------
// Resumen de todos los clientes
// -----------------------------------------------------------------------------

export const CLIENTS_REPORT_PERIODS = [7, 30, 90] as const;

export const clientsReportQuerySchema = clientListQuerySchema.extend({
  days: z.coerce
    .number()
    .int()
    .refine((v) => (CLIENTS_REPORT_PERIODS as readonly number[]).includes(v), { error: 'Elegí 7, 30 o 90 días.' })
    .default(30),
});
export type ClientsReportQuery = z.infer<typeof clientsReportQuerySchema>;

export interface ClientAdherenceSummary {
  /** Promedio de los días con registro (marcas o agua) que ya terminaron. */
  averagePct: number | null;
  /** Días con registro dentro del período. */
  daysRecorded: number;
  workoutsPlanned: number;
  workoutsDone: number;
}

export interface ClientMeasurementSummary {
  lastMeasuredAt: string | null;
  weight: MetricPoint | null;
  /** Peso actual menos el del inicio del período (o el primero dentro de él). */
  weightChange: number | null;
}

export interface ClientQuestionnaireSummary {
  periodStart: string;
  status: QuestionnaireResponseStatus;
  /** Contestado y sin revisar. */
  toReview: boolean;
}

export interface ClientReportRow {
  client: ClientSummary;
  adherence: ClientAdherenceSummary | null;
  measurements: ClientMeasurementSummary | null;
  questionnaire: ClientQuestionnaireSummary | null;
}

export interface ClientsReport {
  from: string;
  to: string;
  days: number;
  /** Qué columnas trae (según los permisos de quien consulta). */
  sections: { adherence: boolean; measurements: boolean; questionnaire: boolean };
  items: ClientReportRow[];
  nextCursor: string | null;
}

// -----------------------------------------------------------------------------
// Cifras del Inicio del equipo
// -----------------------------------------------------------------------------

/** Tope de los contadores del Inicio: más allá se muestra «999+». */
export const OVERVIEW_COUNT_CAP = 999;

export interface CappedCount {
  count: number;
  /** Hay más que el tope. */
  more: boolean;
}

/**
 * Cifras de la clínica para el Inicio, calculadas en la API sobre todos los
 * clientes que la persona ve (no sobre una página de la lista).
 */
export interface TeamOverview {
  from: string;
  to: string;
  /** Prospectos, activos y en pausa. */
  clientsInCare: CappedCount;
  /** Promedio de los clientes en atención con registro en el período; null sin permiso. */
  adherence: { averagePct: number | null; clients: number } | null;
  /** Lo mismo que lista «Cuestionarios por revisar»; null sin permiso. */
  questionnairesToReview: CappedCount | null;
}
