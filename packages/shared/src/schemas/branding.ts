import { z } from 'zod';
import { hexColorSchema } from './organization';

const nullableColor = hexColorSchema.nullable().optional();

export const brandingInputSchema = z.object({
  displayName: z
    .string()
    .trim()
    .max(120, { error: 'El nombre es demasiado largo.' })
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional(),
  primaryColor: nullableColor,
  secondaryColor: nullableColor,
  accentColor: nullableColor,
  fontFamily: z
    .string()
    .trim()
    .max(60)
    .regex(/^[A-Za-z0-9 -]*$/, { error: 'Usá solo el nombre de la fuente (letras, números, espacios y guiones).' })
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional(),
});
export type BrandingInput = z.infer<typeof brandingInputSchema>;

/** Formatos de logo aceptados. SVG no: puede llevar código. */
export const LOGO_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const LOGO_MAX_BYTES = 1024 * 1024;
