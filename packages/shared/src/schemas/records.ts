import { z } from 'zod';
import { isRealDate } from '../dates';

/**
 * Expediente clínico: objetivos y hábitos, condiciones (alergias, enfermedades,
 * antecedentes, lesiones), medicamentos y suplementos, consultas, documentos
 * y consentimientos.
 */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: 'Es demasiado largo.' })
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

const isoDate = (message = 'La fecha no es válida.') =>
  z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()
    .refine((v) => v == null || isRealDate(v), { error: message });

/** Número opcional que llega como número o como texto de un formulario. */
const optionalNumber = (min: number, max: number) =>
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
      return n;
    });

// -----------------------------------------------------------------------------
// Objetivos, hábitos y preferencias (client_intake)
// -----------------------------------------------------------------------------

export const GOALS = {
  fat_loss: 'Bajar grasa',
  weight_gain: 'Subir de peso',
  muscle_gain: 'Ganar masa muscular',
  maintenance: 'Mantener el peso',
  health: 'Mejorar la salud',
  performance: 'Rendimiento deportivo',
  medical: 'Acompañar un tratamiento médico',
} as const;
export type Goal = keyof typeof GOALS;
export const goalSchema = z.enum(Object.keys(GOALS) as [Goal, ...Goal[]]);

export const ACTIVITY_LEVELS = {
  sedentary: 'Sedentario',
  light: 'Ligera (1 a 3 días por semana)',
  moderate: 'Moderada (3 a 5 días por semana)',
  active: 'Alta (6 a 7 días por semana)',
  very_active: 'Muy alta (dos veces al día o trabajo físico)',
} as const;
export type ActivityLevel = keyof typeof ACTIVITY_LEVELS;
export const activityLevelSchema = z.enum(Object.keys(ACTIVITY_LEVELS) as [ActivityLevel, ...ActivityLevel[]]);

export const SMOKING_LABELS = { no: 'No fuma', occasional: 'Ocasional', yes: 'Fuma' } as const;
export const ALCOHOL_LABELS = { no: 'No toma', occasional: 'Ocasional', frequent: 'Frecuente' } as const;

export const intakeInputSchema = z.object({
  goals: z.array(goalSchema).max(7).optional(),
  goalNotes: optionalText(2000),
  activityLevel: activityLevelSchema.nullable().optional(),
  sleepHours: optionalNumber(0, 24),
  stressLevel: optionalNumber(1, 10).refine((v) => v == null || Number.isInteger(v), { error: 'Usá un número entero del 1 al 10.' }),
  smoking: z.enum(['no', 'occasional', 'yes']).nullable().optional(),
  alcohol: z.enum(['no', 'occasional', 'frequent']).nullable().optional(),
  mealsPerDay: optionalNumber(1, 12).refine((v) => v == null || Number.isInteger(v), { error: 'Usá un número entero.' }),
  waterIntakeL: optionalNumber(0, 20),
  foodPreferences: optionalText(4000),
  observations: optionalText(8000),
  customFields: z.record(z.string(), z.unknown()).optional(),
});
export type IntakeInput = z.infer<typeof intakeInputSchema>;

export interface Intake {
  goals: Goal[];
  goalNotes: string | null;
  activityLevel: ActivityLevel | null;
  sleepHours: number | null;
  stressLevel: number | null;
  smoking: keyof typeof SMOKING_LABELS | null;
  alcohol: keyof typeof ALCOHOL_LABELS | null;
  mealsPerDay: number | null;
  waterIntakeL: number | null;
  foodPreferences: string | null;
  observations: string | null;
  customFields: Record<string, unknown>;
  updatedAt: string | null;
}

// -----------------------------------------------------------------------------
// Condiciones: alergias, intolerancias, enfermedades, antecedentes...
// -----------------------------------------------------------------------------

export const CONDITION_KINDS = {
  food_allergy: 'Alergia alimentaria',
  intolerance: 'Intolerancia',
  drug_allergy: 'Alergia a medicamentos',
  disease: 'Enfermedad',
  personal_history: 'Antecedente personal',
  family_history: 'Antecedente familiar',
  injury: 'Lesión',
  surgery: 'Cirugía',
  restriction: 'Restricción alimentaria',
} as const;
export type ConditionKind = keyof typeof CONDITION_KINDS;
export const conditionKindSchema = z.enum(Object.keys(CONDITION_KINDS) as [ConditionKind, ...ConditionKind[]]);

export const SEVERITY_LABELS = {
  mild: 'Leve',
  moderate: 'Moderada',
  severe: 'Grave',
  life_threatening: 'Pone en riesgo la vida',
} as const;
export type Severity = keyof typeof SEVERITY_LABELS;

/**
 * Alérgenos que el sistema entiende. El mismo código va en
 * `client_conditions.code` y en `foods.allergen_codes`, para avisar al armar
 * un plan alimenticio.
 */
export const ALLERGENS = {
  gluten: 'Gluten',
  milk: 'Proteína de la leche',
  lactose: 'Lactosa',
  egg: 'Huevo',
  peanut: 'Maní',
  tree_nuts: 'Nueces y semillas de árbol',
  soy: 'Soya',
  fish: 'Pescado',
  shellfish: 'Mariscos (crustáceos)',
  mollusks: 'Moluscos',
  sesame: 'Ajonjolí',
  mustard: 'Mostaza',
  celery: 'Apio',
  sulfites: 'Sulfitos',
  fructose: 'Fructosa',
} as const;
export type Allergen = keyof typeof ALLERGENS;

/** Tipos que el sistema usa para avisar al armar un plan alimenticio. */
export const FOOD_ALERT_KINDS: readonly ConditionKind[] = ['food_allergy', 'intolerance', 'restriction'];

export const conditionInputSchema = z.object({
  kind: conditionKindSchema,
  name: z.string({ error: 'Escribí el nombre.' }).trim().min(1, { error: 'Escribí el nombre.' }).max(160),
  code: optionalText(60),
  severity: z.enum(['mild', 'moderate', 'severe', 'life_threatening']).nullable().optional(),
  relationship: optionalText(60),
  details: optionalText(2000),
  onsetDate: isoDate(),
  resolvedAt: isoDate(),
  isActive: z.boolean().optional(),
});
export type ConditionInput = z.infer<typeof conditionInputSchema>;
export const conditionUpdateSchema = conditionInputSchema.partial();
export type ConditionUpdate = z.infer<typeof conditionUpdateSchema>;

export interface Condition {
  id: string;
  kind: ConditionKind;
  name: string;
  code: string | null;
  severity: Severity | null;
  relationship: string | null;
  details: string | null;
  onsetDate: string | null;
  resolvedAt: string | null;
  isActive: boolean;
  createdAt: string;
}

// -----------------------------------------------------------------------------
// Medicamentos y suplementos que ya toma
// -----------------------------------------------------------------------------

export const MEDICATION_KIND_LABELS = { medication: 'Medicamento', supplement: 'Suplemento' } as const;

export const medicationInputSchema = z.object({
  kind: z.enum(['medication', 'supplement']),
  name: z.string({ error: 'Escribí el nombre.' }).trim().min(1, { error: 'Escribí el nombre.' }).max(160),
  dose: optionalText(80),
  frequency: optionalText(80),
  reason: optionalText(200),
  /** Cuándo tomarlo, como lo diría el profesional ("después de almorzar"). */
  timingNote: optionalText(200),
  /** Hora del recordatorio (HH:MM). */
  scheduledTime: z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()
    .refine((v) => v == null || /^([01]\d|2[0-3]):[0-5]\d$/.test(v), { error: 'Escribí la hora como 07:30.' }),
  /** Días en que va en el checklist (bits de lunes a domingo); null = solo queda anotado (D153). */
  daysOfWeek: z.number({ error: 'Elegí al menos un día.' }).int().min(1, { error: 'Elegí al menos un día.' }).max(127).nullable().optional(),
  startedOn: isoDate(),
  endedOn: isoDate(),
  isActive: z.boolean().optional(),
  notes: optionalText(2000),
});
export type MedicationInput = z.infer<typeof medicationInputSchema>;
export const medicationUpdateSchema = medicationInputSchema.partial();
export type MedicationUpdate = z.infer<typeof medicationUpdateSchema>;

export interface Medication {
  id: string;
  kind: 'medication' | 'supplement';
  name: string;
  dose: string | null;
  frequency: string | null;
  reason: string | null;
  timingNote: string | null;
  scheduledTime: string | null;
  /** Días en que va en el checklist; null = solo queda anotado. */
  daysOfWeek: number | null;
  startedOn: string | null;
  endedOn: string | null;
  isActive: boolean;
  notes: string | null;
  createdAt: string;
}

// -----------------------------------------------------------------------------
// Consultas
// -----------------------------------------------------------------------------

export const CONSULTATION_TYPES = {
  initial: 'Consulta inicial',
  follow_up: 'Seguimiento',
  control: 'Control',
  other: 'Otra',
} as const;
export type ConsultationType = keyof typeof CONSULTATION_TYPES;

const occurredAt = z
  .string({ error: 'Indicá la fecha y hora.' })
  .trim()
  .refine((v) => !Number.isNaN(Date.parse(v)), { error: 'La fecha no es válida.' })
  .refine((v) => Date.parse(v) <= Date.now() + 24 * 3600_000, { error: 'La consulta no puede estar en el futuro.' });

export const consultationInputSchema = z.object({
  consultationType: z.enum(['initial', 'follow_up', 'control', 'other']).default('follow_up'),
  occurredAt,
  durationMin: optionalNumber(1, 600).refine((v) => v == null || Number.isInteger(v), { error: 'Usá minutos enteros.' }),
  reason: optionalText(500),
  notes: optionalText(20000),
  assessment: optionalText(8000),
  planNotes: optionalText(8000),
  nextVisitOn: isoDate(),
  customFields: z.record(z.string(), z.unknown()).optional(),
});
export type ConsultationInput = z.infer<typeof consultationInputSchema>;
export const consultationUpdateSchema = consultationInputSchema.partial();
export type ConsultationUpdate = z.infer<typeof consultationUpdateSchema>;

export const consultationListQuerySchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type ConsultationListQuery = z.infer<typeof consultationListQuerySchema>;

export interface Consultation {
  id: string;
  consultationType: ConsultationType;
  occurredAt: string;
  durationMin: number | null;
  reason: string | null;
  notes: string | null;
  assessment: string | null;
  planNotes: string | null;
  nextVisitOn: string | null;
  customFields: Record<string, unknown>;
  membershipId: string;
  professionalName: string;
  closedAt: string | null;
  createdAt: string;
}

// -----------------------------------------------------------------------------
// Documentos del expediente
// -----------------------------------------------------------------------------

export const DOCUMENT_CATEGORIES = {
  lab_result: 'Examen de laboratorio',
  medical_report: 'Informe o referencia médica',
  consent: 'Consentimiento firmado',
  device_report: 'Reporte de equipo (InBody u otro)',
  other: 'Otro',
} as const;
export type DocumentCategory = keyof typeof DOCUMENT_CATEGORIES;

export const DOCUMENT_MIME_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'] as const;
export type DocumentMime = (typeof DOCUMENT_MIME_TYPES)[number];
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

/** Datos del documento; viajan en la dirección (el cuerpo es el archivo). */
export const documentUploadQuerySchema = z.object({
  category: z.enum(['lab_result', 'medical_report', 'consent', 'device_report', 'other']).default('other'),
  title: z.string({ error: 'Poné un título.' }).trim().min(1, { error: 'Poné un título.' }).max(160),
  documentDate: isoDate(),
  notes: optionalText(1000),
  fileName: optionalText(200),
});
export type DocumentUploadQuery = z.infer<typeof documentUploadQuerySchema>;

export interface ClientDocument {
  id: string;
  category: DocumentCategory;
  title: string;
  documentDate: string | null;
  notes: string | null;
  fileName: string | null;
  mimeType: string;
  sizeBytes: number;
  uploadedByName: string | null;
  createdAt: string;
}

// -----------------------------------------------------------------------------
// Consentimientos (Ley 8968)
// -----------------------------------------------------------------------------

export const CONSENT_KINDS = {
  data_processing: 'Tratamiento de datos personales',
  sensitive_data: 'Datos de salud (datos sensibles)',
  progress_photos: 'Fotos de progreso',
  ai_processing: 'Apoyo con inteligencia artificial',
  communications: 'Recordatorios y mensajes',
  terms: 'Condiciones del servicio',
} as const;
export type ConsentKind = keyof typeof CONSENT_KINDS;
export const consentKindSchema = z.enum(Object.keys(CONSENT_KINDS) as [ConsentKind, ...ConsentKind[]]);

/** Consentimientos que la ley pide para llevar el expediente clínico. */
export const RECORD_CONSENT_KINDS: readonly ConsentKind[] = ['data_processing', 'sensitive_data'];

export const consentDocumentInputSchema = z.object({
  kind: consentKindSchema,
  title: z.string({ error: 'Poné un título.' }).trim().min(1, { error: 'Poné un título.' }).max(160),
  bodyMd: z.string({ error: 'Escribí el texto.' }).trim().min(20, { error: 'El texto es demasiado corto.' }).max(40000),
  effectiveFrom: z
    .string({ error: 'Indicá desde cuándo rige.' })
    .trim()
    .refine(isRealDate, { error: 'La fecha no es válida.' }),
});
export type ConsentDocumentInput = z.infer<typeof consentDocumentInputSchema>;
export const consentDocumentUpdateSchema = consentDocumentInputSchema.omit({ kind: true }).partial();
export type ConsentDocumentUpdate = z.infer<typeof consentDocumentUpdateSchema>;

export interface ConsentDocument {
  id: string;
  kind: ConsentKind;
  version: number;
  title: string;
  bodyMd: string;
  effectiveFrom: string;
  publishedAt: string | null;
  isPlatformTemplate: boolean;
  createdAt: string;
}

export const CONSENT_METHODS = { in_person: 'En persona', paper: 'En papel firmado', web: 'En línea' } as const;

export const consentDecisionSchema = z.object({
  consentDocumentId: z.uuid({ error: 'Elegí el texto de consentimiento.' }),
  granted: z.boolean(),
  method: z.enum(['in_person', 'paper']),
  evidenceDocumentId: z.uuid().nullable().optional(),
});
export type ConsentDecisionInput = z.infer<typeof consentDecisionSchema>;

export interface ConsentDecision {
  id: string;
  kind: ConsentKind;
  consentDocumentId: string;
  documentTitle: string;
  documentVersion: number;
  granted: boolean;
  method: keyof typeof CONSENT_METHODS;
  decidedAt: string;
  recordedByName: string | null;
}

export interface ClientConsentState {
  /** Última decisión por tipo (vigente). */
  current: Partial<Record<ConsentKind, ConsentDecision>>;
  history: ConsentDecision[];
}

// -----------------------------------------------------------------------------
// Cédula (dato personal cifrado)
// -----------------------------------------------------------------------------

/**
 * Cédula, DIMEX o pasaporte. Se guarda sin espacios ni guiones y en
 * mayúsculas; la API la cifra y nunca la escribe en los registros.
 */
export const nationalIdSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s.-]/g, '').toUpperCase())
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional()
  .refine((v) => v == null || /^[0-9A-Z]{5,20}$/.test(v), { error: 'Escribí la identificación sin símbolos (de 5 a 20 letras o números).' });

/** Muestra solo los últimos cuatro caracteres. */
export function maskNationalId(value: string): string {
  return value.length <= 4 ? value : `${'•'.repeat(value.length - 4)}${value.slice(-4)}`;
}
