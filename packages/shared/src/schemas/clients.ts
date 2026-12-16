import { z } from 'zod';
import { isRealDate } from '../dates';
import { nationalIdSchema } from './records';

export const clientStatusSchema = z.enum(['prospect', 'active', 'paused', 'discharged', 'archived']);
export type ClientStatus = z.infer<typeof clientStatusSchema>;

export const CLIENT_STATUS_LABELS: Record<ClientStatus, string> = {
  prospect: 'Prospecto',
  active: 'Activo',
  paused: 'En pausa',
  discharged: 'De alta',
  archived: 'Archivado',
};

/** Estados que cuentan para el límite de clientes activos del plan. */
export const CLIENT_COUNTED_STATUSES: readonly ClientStatus[] = ['prospect', 'active', 'paused'];

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: 'Es demasiado largo.' })
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

const birthDate = z
  .string()
  .trim()
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional()
  .refine((v) => v == null || isRealDate(v), {
    error: 'La fecha no es válida.',
  })
  .refine((v) => v == null || (v >= '1900-01-01' && Date.parse(`${v}T00:00:00Z`) <= Date.now()), {
    error: 'La fecha de nacimiento no puede ser futura.',
  });

const optionalEmail = z
  .string()
  .trim()
  .toLowerCase()
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional()
  .refine((v) => v == null || z.email().safeParse(v).success, { error: 'El correo no es válido.' });

export const emergencyContactSchema = z
  .object({
    name: z.string().trim().max(120).default(''),
    phone: z.string().trim().max(40).default(''),
    relationship: z.string().trim().max(60).default(''),
  })
  .nullable()
  .optional()
  .transform((v) => (v && (v.name || v.phone) ? v : null));

const clientFields = {
  firstName: z.string({ error: 'Escribí el nombre.' }).trim().min(1, { error: 'Escribí el nombre.' }).max(80),
  lastName: z.string({ error: 'Escribí los apellidos.' }).trim().min(1, { error: 'Escribí los apellidos.' }).max(80),
  birthDate,
  sex: z.enum(['female', 'male']).nullable().optional(),
  genderIdentity: text(60),
  email: optionalEmail,
  phone: text(40),
  nationalId: nationalIdSchema,
  city: text(80),
  occupation: text(120),
  emergencyContact: emergencyContactSchema,
  status: z.enum(['prospect', 'active', 'paused', 'discharged']).optional(),
  primaryMembershipId: z.uuid().nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  customFields: z.record(z.string(), z.unknown()).optional(),
};

export const clientCreateSchema = z.object(clientFields);
export type ClientCreateInput = z.infer<typeof clientCreateSchema>;

export const clientUpdateSchema = z.object(clientFields).partial();
export type ClientUpdateInput = z.infer<typeof clientUpdateSchema>;

export const clientListQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  status: z.enum(['current', 'prospect', 'active', 'paused', 'discharged', 'archived', 'all']).default('current'),
  mine: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  cursor: z.string().max(400).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type ClientListQuery = z.infer<typeof clientListQuerySchema>;

export interface ClientSummary {
  id: string;
  code: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  status: ClientStatus;
  primaryMembershipId: string | null;
  hasPortalAccess: boolean;
}

export interface CareTeamMember {
  membershipId: string;
  firstName: string;
  lastName: string;
  role: 'primary' | 'support';
  specialtyCode: string | null;
}

export interface ClientDetail extends ClientSummary {
  birthDate: string | null;
  sex: 'female' | 'male' | null;
  genderIdentity: string | null;
  /** Cédula descifrada; solo la reciben quienes pueden ver al cliente. */
  nationalId: string | null;
  city: string | null;
  occupation: string | null;
  emergencyContact: { name: string; phone: string; relationship: string } | null;
  tags: string[];
  customFields: Record<string, unknown>;
  careTeam: CareTeamMember[];
  createdAt: string;
  archivedAt: string | null;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export const careTeamAddSchema = z.object({ membershipId: z.uuid({ error: 'Elegí un profesional.' }) });
export type CareTeamAddInput = z.infer<typeof careTeamAddSchema>;
