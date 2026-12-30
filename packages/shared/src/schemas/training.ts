import { z } from 'zod';
import { isRealDate } from '../dates';
import type { ClientSummary } from './clients';

/**
 * Entrenamiento: biblioteca de ejercicios (con imágenes y videos de YouTube),
 * rutinas asignadas al cliente (con versiones y plantillas) y el registro de
 * las sesiones que el cliente hace.
 */

// -----------------------------------------------------------------------------
// Ayudas
// -----------------------------------------------------------------------------

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: 'Es demasiado largo.' })
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

const requiredText = (max: number, message: string) =>
  z.string({ error: message }).trim().min(1, { error: message }).max(max, { error: 'Es demasiado largo.' });

/** Entero que llega como número o como texto de un formulario. */
const optionalInt = (min: number, max: number) =>
  z
    .union([z.number(), z.string().trim()])
    .nullable()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined) return undefined;
      if (v === null || v === '') return null;
      const n = typeof v === 'number' ? v : Number(v.replace(',', '.'));
      if (!Number.isInteger(n) || n < min || n > max) {
        ctx.addIssue({ code: 'custom', message: `Escribí un número entero entre ${min} y ${max}.` });
        return z.NEVER;
      }
      return n;
    });

const optionalDecimal = (min: number, max: number) =>
  z
    .union([z.number(), z.string().trim()])
    .nullable()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined) return undefined;
      if (v === null || v === '') return null;
      const n = typeof v === 'number' ? v : Number(v.replace(',', '.'));
      if (!Number.isFinite(n) || n < min || n > max) {
        ctx.addIssue({ code: 'custom', message: `Debe estar entre ${min} y ${max}.` });
        return z.NEVER;
      }
      return Math.round(n * 100) / 100;
    });

const isoDate = () =>
  z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()
    .refine((v) => v == null || isRealDate(v), { error: 'La fecha no es válida.' });

const timeOfDay = () =>
  z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()
    .refine((v) => v == null || /^([01]\d|2[0-3]):[0-5]\d$/.test(v), { error: 'Escribí la hora como 07:30.' });

const dateField = z.string({ error: 'Indicá la fecha.' }).refine(isRealDate, { error: 'La fecha no es válida.' });

// -----------------------------------------------------------------------------
// Videos de YouTube (D64)
// -----------------------------------------------------------------------------

/**
 * Saca el identificador de un enlace de YouTube (watch?v=, youtu.be/,
 * shorts/, embed/ o live/). Devuelve null si el enlace no es de YouTube.
 */
export function youTubeVideoId(raw: string): string | null {
  const m = /^https?:\/\/([^/?#]+)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(raw.trim());
  if (!m) return null;
  const host = m[1]!.toLowerCase().replace(/^(www|m|music)\./, '');
  const path = m[2] ?? '';
  const query = m[3] ?? '';
  const valid = (id: string | null | undefined) => (id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null);
  if (host === 'youtu.be') return valid(path.split('/')[1]);
  if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null;
  if (path === '/watch') return valid(/[?&]v=([^&]*)/.exec(query)?.[1]);
  const [, kind, id] = path.split('/');
  if (kind === 'shorts' || kind === 'embed' || kind === 'live') return valid(id);
  return null;
}

/** Enlace normal de un video de YouTube (lo que se guarda). */
export const youTubeWatchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;
/** Enlace para incrustar el video sin cookies de seguimiento. */
export const youTubeEmbedUrl = (id: string) => `https://www.youtube-nocookie.com/embed/${id}`;

// -----------------------------------------------------------------------------
// Ejercicios
// -----------------------------------------------------------------------------

export const EXERCISE_DIFFICULTIES = {
  beginner: 'Principiante',
  intermediate: 'Intermedio',
  advanced: 'Avanzado',
} as const;
export type ExerciseDifficulty = keyof typeof EXERCISE_DIFFICULTIES;

export const BODY_REGIONS = { upper: 'Tren superior', lower: 'Tren inferior', core: 'Zona media', full_body: 'Cuerpo completo' } as const;
export type BodyRegion = keyof typeof BODY_REGIONS;

export interface MuscleGroup {
  id: string;
  code: string;
  name: string;
  bodyRegion: BodyRegion | null;
}

export const exerciseInputSchema = z.object({
  name: requiredText(120, 'Escribí el nombre del ejercicio.'),
  primaryMuscleGroupId: z.uuid({ error: 'Elegí el músculo principal.' }).nullable().optional(),
  secondaryMuscleGroupIds: z.array(z.uuid()).max(8, { error: 'Son demasiados músculos.' }).default([]),
  equipment: optionalText(80),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']).nullable().optional(),
  instructions: optionalText(4000),
});
export type ExerciseInput = z.infer<typeof exerciseInputSchema>;
export const exerciseUpdateSchema = exerciseInputSchema.partial().extend({ isActive: z.boolean().optional() });
export type ExerciseUpdate = z.infer<typeof exerciseUpdateSchema>;

export const exerciseListQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  muscle: z.uuid().optional(),
  scope: z.enum(['all', 'own']).default('all'),
  includeInactive: z
    .enum(['1', '0', 'true', 'false'])
    .optional()
    .transform((v) => v === '1' || v === 'true'),
  cursor: z.string().max(400).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type ExerciseListQuery = z.infer<typeof exerciseListQuerySchema>;

export const EXERCISE_MEDIA_KINDS = ['image', 'video'] as const;
export type ExerciseMediaKind = (typeof EXERCISE_MEDIA_KINDS)[number];

/** Imágenes que se aceptan para un ejercicio (D65). */
export const EXERCISE_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const EXERCISE_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
/** Máximo de imágenes y videos por ejercicio en una organización. */
export const EXERCISE_MEDIA_MAX = 10;

export const exerciseVideoInputSchema = z.object({
  url: z
    .string({ error: 'Pegá el enlace del video.' })
    .trim()
    .max(300, { error: 'El enlace es demasiado largo.' })
    .refine((v) => youTubeVideoId(v) !== null, { error: 'Pegá un enlace de YouTube, por ejemplo https://youtu.be/…' }),
  caption: optionalText(200),
});
export type ExerciseVideoInput = z.infer<typeof exerciseVideoInputSchema>;

/** La imagen va en el cuerpo tal cual; la leyenda, en la dirección. */
export const exerciseImageQuerySchema = z.object({ caption: optionalText(200) });
export type ExerciseImageQuery = z.infer<typeof exerciseImageQuerySchema>;

export interface ExerciseMedia {
  id: string;
  kind: ExerciseMediaKind;
  /** Video: enlace de YouTube. Imagen: ruta de la API que entrega el archivo. */
  url: string;
  /** Solo videos: identificador de YouTube, para incrustarlo. */
  youTubeId: string | null;
  caption: string | null;
  /** La agregó esta organización (la puede quitar). */
  own: boolean;
}

export interface Exercise {
  id: string;
  /** Es de la biblioteca de la plataforma (no se edita). */
  isPlatform: boolean;
  name: string;
  primaryMuscleGroup: MuscleGroup | null;
  secondaryMuscleGroups: MuscleGroup[];
  equipment: string | null;
  difficulty: ExerciseDifficulty | null;
  instructions: string | null;
  isActive: boolean;
  media: ExerciseMedia[];
}

// -----------------------------------------------------------------------------
// Rutinas
// -----------------------------------------------------------------------------

export const ROUTINE_STATUS_LABELS = { draft: 'Borrador', active: 'Vigente', archived: 'Archivada' } as const;
export type RoutineStatus = keyof typeof ROUTINE_STATUS_LABELS;

export const routineExerciseInputSchema = z.object({
  exerciseId: z.uuid({ error: 'Elegí el ejercicio.' }),
  blockLabel: optionalText(10),
  sets: optionalInt(1, 50),
  reps: optionalText(30),
  load: optionalText(40),
  restSeconds: optionalInt(0, 1800),
  tempo: optionalText(20),
  effort: optionalText(20),
  duration: optionalText(30),
  distance: optionalText(30),
  notes: optionalText(500),
});
export type RoutineExerciseInput = z.infer<typeof routineExerciseInputSchema>;

export const routineSessionInputSchema = z.object({
  name: requiredText(80, 'Escribí el nombre de la sesión.'),
  /** Máscara de días (lunes = 1, martes = 2, … domingo = 64); 0 = sesión libre. */
  daysOfWeek: z.number().int().min(0).max(127).default(0),
  scheduledTime: timeOfDay(),
  focus: optionalText(120),
  notes: optionalText(1000),
  exercises: z
    .array(routineExerciseInputSchema)
    .min(1, { error: 'Agregá al menos un ejercicio a la sesión.' })
    .max(30, { error: 'Son demasiados ejercicios para una sesión.' }),
});
export type RoutineSessionInput = z.infer<typeof routineSessionInputSchema>;

/** Todo el contenido de un borrador o una plantilla; se guarda completo. */
export const routineContentSchema = z
  .object({
    name: requiredText(120, 'Escribí el nombre de la rutina.'),
    goal: optionalText(200),
    validFrom: isoDate(),
    validTo: isoDate(),
    notes: optionalText(4000),
    sessions: z.array(routineSessionInputSchema).max(14, { error: 'Son demasiadas sesiones.' }).default([]),
  })
  .refine((v) => !v.validFrom || !v.validTo || v.validTo >= v.validFrom, { path: ['validTo'], error: 'Debe ser después del inicio.' });
export type RoutineContent = z.infer<typeof routineContentSchema>;

export const routineCreateSchema = z.object({
  name: optionalText(120),
  fromId: z.uuid().nullable().optional(),
});
export type RoutineCreate = z.infer<typeof routineCreateSchema>;

export const routineSaveAsTemplateSchema = z.object({ name: requiredText(120, 'Escribí el nombre de la plantilla.') });
export type RoutineSaveAsTemplateInput = z.infer<typeof routineSaveAsTemplateSchema>;

export interface RoutineSummary {
  id: string;
  clientId: string | null;
  isTemplate: boolean;
  name: string;
  goal: string | null;
  status: RoutineStatus;
  version: number;
  validFrom: string | null;
  validTo: string | null;
  sessionCount: number;
  basedOnRoutineId: string | null;
  /** Usuario que la creó (D174): «Mías» en Rutinas. */
  createdBy: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RoutineExercise {
  id: string;
  exerciseId: string;
  exerciseName: string;
  primaryMuscle: string | null;
  blockLabel: string | null;
  sets: number | null;
  reps: string | null;
  load: string | null;
  restSeconds: number | null;
  tempo: string | null;
  effort: string | null;
  duration: string | null;
  distance: string | null;
  notes: string | null;
}

export interface RoutineSession {
  id: string;
  name: string;
  daysOfWeek: number;
  scheduledTime: string | null;
  focus: string | null;
  notes: string | null;
  exercises: RoutineExercise[];
}

export interface Routine extends RoutineSummary {
  notes: string | null;
  sessions: RoutineSession[];
}

// -----------------------------------------------------------------------------
// Campos de los ejercicios en el editor (D162)
// -----------------------------------------------------------------------------

/**
 * Campos de cada ejercicio de una rutina, en el orden en que salen en la
 * tarjeta del editor. Cada persona del equipo elige cuáles ve.
 */
export const ROUTINE_EXERCISE_FIELDS = [
  { key: 'sets', label: 'Series', short: 'Series', example: '4' },
  { key: 'reps', label: 'Repeticiones', short: 'Reps', example: '10-12' },
  { key: 'restSeconds', label: 'Descanso', short: 'Desc. (s)', example: '60 s' },
  { key: 'blockLabel', label: 'Bloque', short: 'Bloque', example: 'A1' },
  { key: 'load', label: 'Carga', short: 'Carga', example: '20 kg' },
  { key: 'tempo', label: 'Tempo', short: 'Tempo', example: '3-1-1' },
  { key: 'effort', label: 'Esfuerzo (RPE o RIR)', short: 'Esfuerzo', example: 'RPE 8' },
  { key: 'duration', label: 'Tiempo', short: 'Tiempo', example: '20 min' },
  { key: 'distance', label: 'Distancia', short: 'Distancia', example: '5 km' },
  { key: 'notes', label: 'Indicaciones', short: 'Indicaciones', example: 'Codos pegados' },
] as const;
export type RoutineExerciseField = (typeof ROUTINE_EXERCISE_FIELDS)[number]['key'];
export const ROUTINE_EXERCISE_FIELD_KEYS = ROUTINE_EXERCISE_FIELDS.map((f) => f.key) as [RoutineExerciseField, ...RoutineExerciseField[]];

/** Lo que ve quien nunca configuró sus campos: lo de siempre, sin los tres nuevos. */
export const DEFAULT_ROUTINE_EXERCISE_FIELDS: readonly RoutineExerciseField[] = ['sets', 'reps', 'restSeconds', 'blockLabel', 'load', 'tempo', 'notes'];

export const routineEditorSettingsSchema = z.object({
  exerciseFields: z
    .array(z.enum(ROUTINE_EXERCISE_FIELD_KEYS, { error: 'Ese campo no existe.' }))
    .max(ROUTINE_EXERCISE_FIELD_KEYS.length)
    // Sin repetidos y en el orden de la tarjeta.
    .transform((v) => ROUTINE_EXERCISE_FIELD_KEYS.filter((k) => v.includes(k))),
});
export type RoutineEditorSettingsInput = z.infer<typeof routineEditorSettingsSchema>;

export interface RoutineEditorSettings {
  exerciseFields: RoutineExerciseField[];
  /** Todavía no los configuró: son los de siempre. */
  isDefault: boolean;
}

// -----------------------------------------------------------------------------
// Asignar rutinas (D158)
// -----------------------------------------------------------------------------

/** Clientes a los que se asigna una plantilla en un solo paso. */
export const ROUTINE_ASSIGN_MAX_CLIENTS = 30;

export const trainingClientsQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  /** without: sin rutina vigente; with: con rutina vigente. */
  routine: z.enum(['all', 'without', 'with']).default('all'),
  cursor: z.string().max(400).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type TrainingClientsQuery = z.infer<typeof trainingClientsQuerySchema>;

export const routineAssignSchema = z.object({
  templateId: z.uuid({ error: 'Elegí la rutina.' }),
  clientIds: z
    .array(z.uuid())
    .min(1, { error: 'Elegí al menos un cliente.' })
    .max(ROUTINE_ASSIGN_MAX_CLIENTS, { error: `Se asigna a ${ROUTINE_ASSIGN_MAX_CLIENTS} clientes como máximo por vez.` })
    .transform((ids) => [...new Set(ids)]),
});
export type RoutineAssignInput = z.infer<typeof routineAssignSchema>;

export interface RoutineAssignResult {
  assigned: number;
}

/** Un cliente en «Entrenamientos»: su rutina y lo último que registró. */
export interface TrainingClientRow {
  client: ClientSummary;
  active: { id: string; name: string; validFrom: string | null; validTo: string | null } | null;
  /** Borrador sin publicar más reciente: el cliente no lo ve. */
  draft: { id: string; name: string } | null;
  lastWorkout: { performedOn: string; sessionName: string; status: WorkoutStatus } | null;
}

// -----------------------------------------------------------------------------
// Registro de lo hecho (D67)
// -----------------------------------------------------------------------------

export const WORKOUT_STATUS_LABELS = { completed: 'Completa', partial: 'Incompleta', skipped: 'No la hice' } as const;
export type WorkoutStatus = keyof typeof WORKOUT_STATUS_LABELS;

export const workoutSetSchema = z.object({
  reps: optionalInt(0, 500),
  loadKg: optionalDecimal(0, 1000),
});
export type WorkoutSet = { reps: number | null; loadKg: number | null };

export const workoutLogExerciseInputSchema = z.object({
  routineExerciseId: z.uuid({ error: 'Indicá el ejercicio.' }),
  completed: z.boolean().default(true),
  sets: z.array(workoutSetSchema).max(50, { error: 'Son demasiadas series.' }).default([]),
  note: optionalText(500),
});
export type WorkoutLogExerciseInput = z.infer<typeof workoutLogExerciseInputSchema>;

export const workoutLogInputSchema = z.object({
  date: dateField,
  sessionId: z.uuid({ error: 'Indicá la sesión.' }),
  status: z.enum(['completed', 'partial', 'skipped'], { error: 'Indicá cómo te fue con la sesión.' }).default('completed'),
  perceivedEffort: optionalInt(1, 10),
  rating: optionalInt(1, 5),
  durationMin: optionalInt(1, 600),
  comment: optionalText(1000),
  exercises: z.array(workoutLogExerciseInputSchema).max(30).default([]),
});
export type WorkoutLogInput = z.infer<typeof workoutLogInputSchema>;

export const workoutLogDeleteSchema = z.object({ date: dateField, sessionId: z.uuid({ error: 'Indicá la sesión.' }) });
export type WorkoutLogDelete = z.infer<typeof workoutLogDeleteSchema>;

export const workoutDayQuerySchema = z.object({ date: dateField.optional() });
export const workoutHistoryQuerySchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type WorkoutHistoryQuery = z.infer<typeof workoutHistoryQuerySchema>;

export interface WorkoutLogExercise {
  routineExerciseId: string;
  exerciseName: string;
  completed: boolean;
  sets: WorkoutSet[];
  note: string | null;
}

export interface WorkoutLog {
  id: string;
  routineId: string;
  sessionId: string;
  sessionName: string;
  performedOn: string;
  status: WorkoutStatus;
  perceivedEffort: number | null;
  rating: number | null;
  durationMin: number | null;
  comment: string | null;
  exercises: WorkoutLogExercise[];
  updatedAt: string;
}

/** Una sesión de la rutina vista en un día, con lo que el cliente registró. */
export interface WorkoutDaySession {
  session: RoutineSession;
  /** La sesión toca ese día según la rutina (las libres nunca están planificadas). */
  planned: boolean;
  log: WorkoutLog | null;
}

/** Semana del portal (D164): qué registró el cliente cada día, para la vista «Mi rutina semanal». */
export const WORKOUT_WEEK_MAX_DAYS = 14;
export const workoutWeekQuerySchema = z
  .object({
    from: z.string().refine(isRealDate, { error: 'La fecha no es válida.' }),
    to: z.string().refine(isRealDate, { error: 'La fecha no es válida.' }),
  })
  .refine((v) => v.from <= v.to, { error: 'La fecha inicial va antes que la final.', path: ['from'] });
export type WorkoutWeekQuery = z.infer<typeof workoutWeekQuerySchema>;

export interface WorkoutWeekLog {
  date: string;
  sessionId: string;
  sessionName: string;
  status: WorkoutStatus;
}

export interface WorkoutWeek {
  from: string;
  to: string;
  today: string;
  logs: WorkoutWeekLog[];
}

/** Lo que ve el cliente en el portal para un día. */
export interface WorkoutDay {
  date: string;
  today: string;
  editable: boolean;
  routine: Pick<Routine, 'id' | 'name' | 'goal' | 'version' | 'notes'> | null;
  nextRoutineFrom: string | null;
  sessions: WorkoutDaySession[];
  /** Imágenes y videos de los ejercicios de la rutina, por id de ejercicio. */
  media: Record<string, ExerciseMedia[]>;
  /** Instrucciones de los ejercicios de la rutina, por id de ejercicio. */
  instructions: Record<string, string | null>;
}
