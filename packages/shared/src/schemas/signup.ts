import { z } from 'zod';
import { newPasswordSchema } from './auth';

/** Subdominios que no puede usar una organización. */
export const RESERVED_SLUGS = [
  'www', 'app', 'api', 'admin', 'panel', 'soporte', 'support', 'ayuda', 'help', 'mail', 'correo', 'smtp',
  'static', 'assets', 'cdn', 'files', 'archivos', 'demo', 'test', 'prueba', 'staging', 'dev', 'status',
  'blog', 'docs', 'login', 'ingresar', 'registro', 'signup', 'billing', 'cobros', 'plataforma', 'platform', 'localhost',
] as const;

export const slugSchema = z
  .string({ error: 'Escribí la dirección.' })
  .trim()
  .toLowerCase()
  .min(3, { error: 'La dirección debe tener al menos 3 caracteres.' })
  .max(63, { error: 'La dirección puede tener hasta 63 caracteres.' })
  .regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/, { error: 'Usá solo letras sin tildes, números y guiones (sin guion al inicio ni al final).' })
  .refine((s) => !(RESERVED_SLUGS as readonly string[]).includes(s), { error: 'Esa dirección está reservada. Probá con otra.' });

/** Sugiere una dirección a partir del nombre: "Clínica Vida Sana" → "clinica-vida-sana". */
export function suggestSlug(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63)
    .replace(/-+$/g, '');
}

const personName = (label: string) =>
  z.string({ error: `Escribí ${label}.` }).trim().min(1, { error: `Escribí ${label}.` }).max(80, { error: 'Es demasiado largo.' });

export const signupSchema = z.object({
  organizationName: z
    .string({ error: 'Escribí el nombre de tu consultorio o empresa.' })
    .trim()
    .min(2, { error: 'Escribí el nombre de tu consultorio o empresa.' })
    .max(120, { error: 'El nombre es demasiado largo.' }),
  slug: slugSchema,
  firstName: personName('tu nombre'),
  lastName: personName('tus apellidos'),
  email: z.string({ error: 'Escribí tu correo.' }).trim().toLowerCase().pipe(z.email({ error: 'El correo no es válido.' })),
  password: newPasswordSchema,
});
export type SignupInput = z.infer<typeof signupSchema>;

export interface SignupResult {
  organization: { id: string; slug: string; name: string; trialEndsAt: string | null };
  /** Dirección de ingreso de la organización nueva. */
  loginUrl: string;
}

export interface SlugAvailability {
  slug: string;
  available: boolean;
  reason?: string;
}

/** Qué mostrar en una dirección sin organización: el registro de la plataforma o un aviso. */
export interface PlatformInfo {
  /** La dirección es la de la plataforma (no la de una organización). */
  isPlatformHost: boolean;
  /** Se pueden registrar organizaciones nuevas desde aquí. */
  signupOpen: boolean;
}
