import { z } from 'zod';

/** Reglas de los datos del titular (D98 a D100). */
export const PRIVACY_RULES = {
  /** Días hábiles para responder una solicitud. */
  responseBusinessDays: 5,
  /** Días que el archivo de una exportación se puede descargar. */
  exportTtlDays: 7,
  /** Exportaciones de un mismo cliente por día. */
  exportsPerDay: 3,
  /** Solicitudes abiertas a la vez por cliente. */
  openRequestsPerClient: 5,
} as const;

export const DATA_EXPORT_STATUSES = ['pending', 'processing', 'ready', 'failed', 'expired'] as const;
export type DataExportStatus = (typeof DATA_EXPORT_STATUSES)[number];
export const DATA_EXPORT_STATUS_LABELS: Record<DataExportStatus, string> = {
  pending: 'En cola',
  processing: 'Preparando',
  ready: 'Lista para descargar',
  failed: 'No se pudo preparar',
  expired: 'Vencida',
};

export interface DataExport {
  id: string;
  clientId: string;
  status: DataExportStatus;
  requestedFrom: 'portal' | 'team';
  sizeBytes: number | null;
  createdAt: string;
  completedAt: string | null;
  expiresAt: string | null;
}

export const DATA_REQUEST_TYPES = ['access', 'rectification', 'deletion', 'portability', 'consent_revocation'] as const;
export type DataRequestType = (typeof DATA_REQUEST_TYPES)[number];
export const DATA_REQUEST_TYPE_LABELS: Record<DataRequestType, string> = {
  access: 'Conocer mis datos (acceso)',
  rectification: 'Corregir mis datos (rectificación)',
  deletion: 'Borrar mis datos (supresión)',
  portability: 'Llevarme mis datos (portabilidad)',
  consent_revocation: 'Retirar mi consentimiento',
};
/** Cómo lo ve el equipo. */
export const DATA_REQUEST_TYPE_TEAM_LABELS: Record<DataRequestType, string> = {
  access: 'Acceso',
  rectification: 'Rectificación',
  deletion: 'Supresión',
  portability: 'Portabilidad',
  consent_revocation: 'Retiro del consentimiento',
};

export const DATA_REQUEST_STATUSES = ['received', 'in_progress', 'resolved', 'rejected'] as const;
export type DataRequestStatus = (typeof DATA_REQUEST_STATUSES)[number];
export const DATA_REQUEST_STATUS_LABELS: Record<DataRequestStatus, string> = {
  received: 'Recibida',
  in_progress: 'En proceso',
  resolved: 'Resuelta',
  rejected: 'Rechazada',
};

export interface DataRequest {
  id: string;
  clientId: string;
  clientName: string | null;
  requestType: DataRequestType;
  status: DataRequestStatus;
  channel: 'portal' | 'team';
  details: string | null;
  receivedAt: string;
  dueOn: string;
  overdue: boolean;
  resolvedAt: string | null;
  resolutionNotes: string | null;
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .optional()
    .transform((v) => (v ? v : null));

export const dataRequestCreateSchema = z
  .object({
    requestType: z.enum(DATA_REQUEST_TYPES, { error: 'Elegí qué querés pedir.' }),
    details: optionalText(2000),
  })
  .superRefine((v, ctx) => {
    if (v.requestType === 'rectification' && !v.details) {
      ctx.addIssue({ code: 'custom', path: ['details'], message: 'Contanos qué dato hay que corregir.' });
    }
  });
export type DataRequestCreate = z.infer<typeof dataRequestCreateSchema>;

export const dataRequestUpdateSchema = z
  .object({
    status: z.enum(['in_progress', 'resolved', 'rejected'], { error: 'Elegí el estado.' }),
    resolutionNotes: optionalText(2000),
  })
  .superRefine((v, ctx) => {
    if (v.status !== 'in_progress' && !v.resolutionNotes) {
      ctx.addIssue({ code: 'custom', path: ['resolutionNotes'], message: 'Anotá qué se hizo o por qué se rechaza: el cliente lo ve.' });
    }
  });
export type DataRequestUpdate = z.infer<typeof dataRequestUpdateSchema>;

export const dataRequestListQuerySchema = z.object({
  state: z.enum(['open', 'closed']).default('open'),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type DataRequestListQuery = z.infer<typeof dataRequestListQuerySchema>;
