import { z } from 'zod';
import { measurementInputSchema } from './measurements';

/** Reportes de equipos de composición corporal (InBody). */

export const DEVICE_REPORT_RULES = {
  /** Tamaño máximo del PDF o CSV. */
  maxBytes: 10 * 1024 * 1024,
  /** Páginas que se leen del PDF; la hoja de InBody cabe en una o dos. */
  maxPages: 4,
  pageSize: 20,
} as const;

export const DEVICE_REPORT_STATUSES = {
  needs_review: 'Por revisar',
  confirmed: 'Confirmado',
  discarded: 'Descartado',
  failed: 'No se pudo leer',
  uploaded: 'Subido',
  parsing: 'Leyendo',
} as const;
export type DeviceReportStatus = keyof typeof DEVICE_REPORT_STATUSES;

/** Medidas que leen los lectores de InBody, en el orden en que se muestran. */
export const DEVICE_REPORT_METRICS = [
  'weight',
  'height',
  'muscle_mass_kg',
  'body_fat_pct',
  'total_body_water_l',
  'visceral_fat_level',
  'bmr_device',
  'inbody_score',
] as const;

/** Lo que leyó el lector. Nada de esto está en el expediente hasta confirmar. */
export interface DeviceReportExtracted {
  values: Record<string, number>;
  /** Fecha y hora del reporte, sin zona ("2026-12-10T09:15"), si el lector la encontró. */
  measuredAtLocal: string | null;
  warnings: string[];
}

export interface DeviceReport {
  id: string;
  status: DeviceReportStatus;
  formatName: string | null;
  originalName: string | null;
  mimeType: string;
  extracted: DeviceReportExtracted | null;
  measuredAt: string | null;
  measurementSessionId: string | null;
  error: string | null;
  uploadedByName: string | null;
  reviewedByName: string | null;
  createdAt: string;
  confirmedAt: string | null;
}

export interface DeviceReportPage {
  items: DeviceReport[];
  nextCursor: string | null;
}

export const deviceReportsQuerySchema = z.object({
  cursor: z.string().max(200).optional(),
});
export type DeviceReportsQuery = z.infer<typeof deviceReportsQuerySchema>;

export const deviceReportUploadQuerySchema = z.object({
  name: z
    .string()
    .trim()
    .max(200)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional(),
});
export type DeviceReportUploadQuery = z.infer<typeof deviceReportUploadQuerySchema>;

/** Confirmar: los valores ya revisados (y corregidos si hacía falta) y la fecha de la medición. */
export const deviceReportConfirmSchema = measurementInputSchema.pick({ measuredAt: true, notes: true, values: true, consultationId: true });
export type DeviceReportConfirm = z.infer<typeof deviceReportConfirmSchema>;
