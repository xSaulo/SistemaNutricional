import { z } from 'zod';
export const brandingInputSchema = z.object({
  displayName: z
    .string()
    .trim()
    .max(120, { error: 'El nombre es demasiado largo.' })
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional(),
});
// Los colores y la fuente ya no se configuran: todas las organizaciones usan el tema de la plataforma (D137).
export type BrandingInput = z.infer<typeof brandingInputSchema>;

/** Formatos de logo aceptados. SVG no: puede llevar código. */
export const LOGO_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const LOGO_MAX_BYTES = 1024 * 1024;
