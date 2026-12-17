import { z } from 'zod';
import { isRealDate } from '../dates';

/** Reglas de las fotos de progreso (D112 a D115). */
export const PHOTO_RULES = {
  /** Tamaño máximo del archivo que recibe la API. */
  maxBytes: 8 * 1024 * 1024,
  /** La web achica la foto a este lado mayor antes de subirla. */
  maxSidePx: 1600,
  /** Calidad JPEG con la que la web vuelve a guardar la foto. */
  jpegQuality: 0.85,
  /** Fotos por página. */
  pageSize: 60,
  /** Una foto puede llevar la fecha de hasta este número de días atrás. */
  maxDaysBack: 3650,
} as const;

export const PHOTO_POSES = {
  front: 'De frente',
  side: 'De lado',
  back: 'De espalda',
  other: 'Otra',
} as const;
export type PhotoPose = keyof typeof PHOTO_POSES;
export const photoPoseSchema = z.enum(Object.keys(PHOTO_POSES) as [PhotoPose, ...PhotoPose[]]);

/** Datos de la foto; viajan en la dirección (el cuerpo es la imagen). */
export const photoUploadQuerySchema = z.object({
  takenOn: z
    .string({ error: 'Poné la fecha de la foto.' })
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'La fecha no es válida.' })
    .refine(isRealDate, { error: 'La fecha no es válida.' }),
  pose: photoPoseSchema.default('front'),
  notes: z
    .string()
    .trim()
    .max(500, { error: 'La nota puede tener hasta 500 caracteres.' })
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional(),
});
export type PhotoUploadQuery = z.infer<typeof photoUploadQuerySchema>;

export const photosQuerySchema = z.object({
  cursor: z.string().max(200).optional(),
  pose: photoPoseSchema.optional(),
});
export type PhotosQuery = z.infer<typeof photosQuerySchema>;

export interface ProgressPhoto {
  id: string;
  takenOn: string;
  pose: PhotoPose;
  notes: string | null;
  mimeType: string;
  /** Quién la subió: el cliente o alguien del equipo. */
  uploadedByClient: boolean;
  uploadedByName: string | null;
  /** El cliente solo puede retirar las que subió él. */
  canRetire: boolean;
  createdAt: string;
}

export interface PhotoPage {
  /** Si el cliente dio su consentimiento vigente para fotos de progreso. */
  consent: boolean;
  items: ProgressPhoto[];
  nextCursor: string | null;
}
