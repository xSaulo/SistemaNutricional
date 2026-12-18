import { z } from 'zod';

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

/**
 * Qué mostrar en una dirección sin organización. No hay registro público
 * (D142): cada organización la monta el proveedor.
 */
export interface PlatformInfo {
  /** La dirección es la de la plataforma (no la de una organización). */
  isPlatformHost: boolean;
}
