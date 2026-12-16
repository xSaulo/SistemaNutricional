import { z } from 'zod';
import { ALL_PERMISSIONS, Permission } from '../permissions';
import { newPasswordSchema } from './auth';

const uuid = z.uuid({ error: 'Elegí una opción válida.' });
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: 'Es demasiado largo.' })
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

export const memberStatusSchema = z.enum(['invited', 'active', 'disabled']);
export type MemberStatus = z.infer<typeof memberStatusSchema>;

export const inviteMemberSchema = z.object({
  email: z.string({ error: 'Escribí el correo.' }).trim().toLowerCase().pipe(z.email({ error: 'El correo no es válido.' })),
  firstName: z.string({ error: 'Escribí el nombre.' }).trim().min(1, { error: 'Escribí el nombre.' }).max(80),
  lastName: z.string({ error: 'Escribí los apellidos.' }).trim().min(1, { error: 'Escribí los apellidos.' }).max(80),
  roleId: uuid,
  specialtyCode: optionalText(40),
  professionalTitle: optionalText(120),
});
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;

export const updateMemberSchema = z
  .object({
    roleId: uuid.optional(),
    status: z.enum(['active', 'disabled']).optional(),
    specialtyCode: optionalText(40),
    professionalTitle: optionalText(120),
    licenseNumber: optionalText(60),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { error: 'No hay cambios.' });
export type UpdateMemberInput = z.infer<typeof updateMemberSchema>;

export interface MemberSummary {
  id: string;
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  status: MemberStatus;
  role: { id: string; key: string; name: string };
  specialtyCode: string | null;
  professionalTitle: string | null;
  licenseNumber: string | null;
  joinedAt: string | null;
}

export interface RoleSummary {
  id: string;
  key: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: Permission[];
  memberCount: number;
}

const permissionSchema = z.enum(ALL_PERMISSIONS as [Permission, ...Permission[]], { error: 'Permiso desconocido.' });

export const roleInputSchema = z.object({
  name: z.string({ error: 'Escribí el nombre del rol.' }).trim().min(2, { error: 'Escribí el nombre del rol.' }).max(60),
  description: optionalText(240),
  permissions: z.array(permissionSchema).max(ALL_PERMISSIONS.length),
});
export type RoleInput = z.infer<typeof roleInputSchema>;

export interface Specialty {
  code: string;
  name: string;
}

/** Lo que ve quien abre el enlace de una invitación, antes de aceptarla. */
export interface InvitationInfo {
  kind: 'member' | 'client';
  organizationName: string;
  email: string;
  firstName: string;
  /** La cuenta todavía no tiene contraseña: hay que elegir una para aceptar. */
  needsPassword: boolean;
}

export const acceptInvitationSchema = z.object({
  token: z.string().min(20).max(200),
  password: newPasswordSchema.optional(),
});
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;
