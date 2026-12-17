import { z } from 'zod';
import { isRealDate } from '../dates';

/**
 * Cuestionario semanal: plantillas con versiones (la inicial de la plataforma
 * y las propias), el horario de cada cliente, sus respuestas y la revisión del
 * profesional.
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

const intIn = (min: number, max: number, message: string) =>
  z.union([z.number(), z.string().trim()]).transform((v, ctx) => {
    const n = typeof v === 'number' ? v : Number(v);
    if (v === '' || !Number.isInteger(n) || n < min || n > max) {
      ctx.addIssue({ code: 'custom', message });
      return z.NEVER;
    }
    return n;
  });

const QUESTION_KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;

/** Llave estable de una pregunta a partir de su texto: "¿Cómo dormiste?" → "como_dormiste". */
export function questionKeyFrom(prompt: string): string {
  const base = prompt
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32)
    .replace(/_+$/g, '');
  return /^[a-z]/.test(base) ? base : `p_${base || 'pregunta'}`.slice(0, 32);
}

// -----------------------------------------------------------------------------
// Preguntas y plantillas
// -----------------------------------------------------------------------------

export const QUESTION_TYPE_LABELS = {
  scale: 'Escala',
  number: 'Número',
  text: 'Texto corto',
  long_text: 'Texto libre',
  yes_no: 'Sí o no',
  single_choice: 'Una opción',
  multiple_choice: 'Varias opciones',
} as const;
export type QuestionType = keyof typeof QUESTION_TYPE_LABELS;
export const QUESTION_TYPES = Object.keys(QUESTION_TYPE_LABELS) as QuestionType[];

const CHOICE_TYPES: readonly QuestionType[] = ['single_choice', 'multiple_choice'];

export const questionInputSchema = z
  .object({
    /** Se conserva entre versiones para comparar semanas; si falta, sale del texto. */
    key: z
      .string()
      .trim()
      .transform((v) => (v === '' ? null : v))
      .nullable()
      .optional()
      .refine((v) => v == null || QUESTION_KEY_RE.test(v), { error: 'La llave usa minúsculas, números y guion bajo.' }),
    prompt: requiredText(300, 'Escribí la pregunta.'),
    questionType: z.enum(QUESTION_TYPES as [QuestionType, ...QuestionType[]], { error: 'Elegí el tipo de respuesta.' }),
    scaleMin: z.number().int().min(0).max(10).nullable().optional(),
    scaleMax: z.number().int().min(1).max(10).nullable().optional(),
    options: z
      .array(z.string().trim().min(1, { error: 'La opción no puede quedar vacía.' }).max(100, { error: 'Es demasiado larga.' }))
      .max(12, { error: 'Son demasiadas opciones (máximo 12).' })
      .nullable()
      .optional(),
    isRequired: z.boolean().default(false),
  })
  .superRefine((q, ctx) => {
    if (q.questionType === 'scale') {
      if (q.scaleMin == null || q.scaleMax == null) ctx.addIssue({ code: 'custom', path: ['scaleMax'], message: 'Indicá el mínimo y el máximo de la escala.' });
      else if (q.scaleMin >= q.scaleMax) ctx.addIssue({ code: 'custom', path: ['scaleMax'], message: 'El máximo tiene que ser mayor que el mínimo.' });
    }
    if (CHOICE_TYPES.includes(q.questionType)) {
      const opts = q.options ?? [];
      if (opts.length < 2) ctx.addIssue({ code: 'custom', path: ['options'], message: 'Agregá al menos dos opciones.' });
      if (new Set(opts.map((o) => o.toLowerCase())).size !== opts.length) ctx.addIssue({ code: 'custom', path: ['options'], message: 'Hay opciones repetidas.' });
    }
  })
  .transform((q) => ({
    key: q.key ?? null,
    prompt: q.prompt,
    questionType: q.questionType,
    scaleMin: q.questionType === 'scale' ? (q.scaleMin ?? null) : null,
    scaleMax: q.questionType === 'scale' ? (q.scaleMax ?? null) : null,
    options: CHOICE_TYPES.includes(q.questionType) ? (q.options ?? []) : null,
    isRequired: q.isRequired,
  }));
export type QuestionInput = z.input<typeof questionInputSchema>;
export type QuestionData = z.output<typeof questionInputSchema>;

/** Contenido de una plantilla en borrador: se guarda completo. */
export const questionnaireContentSchema = z
  .object({
    name: requiredText(120, 'Ponele un nombre al cuestionario.'),
    description: optionalText(500),
    questions: z
      .array(questionInputSchema)
      .min(1, { error: 'Agregá al menos una pregunta.' })
      .max(30, { error: 'Son demasiadas preguntas (máximo 30).' }),
  })
  .transform((c, ctx) => {
    // Llaves únicas: las que vienen se respetan; las que faltan salen del texto.
    const used = new Set<string>();
    c.questions.forEach((q, i) => {
      if (!q.key) return;
      if (used.has(q.key)) ctx.addIssue({ code: 'custom', path: ['questions', i, 'key'], message: 'Hay dos preguntas con la misma llave.' });
      used.add(q.key);
    });
    const questions = c.questions.map((q) => {
      if (q.key) return { ...q, key: q.key };
      const base = questionKeyFrom(q.prompt);
      let key = base;
      for (let n = 2; used.has(key); n++) key = `${base}_${n}`;
      used.add(key);
      return { ...q, key };
    });
    return { name: c.name, description: c.description ?? null, questions };
  });
export type QuestionnaireContentInput = z.input<typeof questionnaireContentSchema>;
export type QuestionnaireContent = z.output<typeof questionnaireContentSchema>;

export const questionnaireCreateSchema = z.object({
  name: optionalText(120),
  /** Plantilla de la que se copia (la de la plataforma u otra propia). */
  fromId: z.uuid({ error: 'La plantilla de origen no es válida.' }).nullable().optional(),
});
export type QuestionnaireCreate = z.infer<typeof questionnaireCreateSchema>;

export const questionnaireTemplateListQuerySchema = z.object({
  archived: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => v === true || v === 'true'),
});

export const QUESTIONNAIRE_STATUS_LABELS = { draft: 'Borrador', published: 'Publicada', retired: 'Archivada' } as const;
export type QuestionnaireTemplateStatus = keyof typeof QUESTIONNAIRE_STATUS_LABELS;

export interface QuestionnaireQuestion {
  id: string;
  key: string;
  prompt: string;
  questionType: QuestionType;
  scaleMin: number | null;
  scaleMax: number | null;
  options: string[] | null;
  isRequired: boolean;
}

export interface QuestionnaireTemplateSummary {
  id: string;
  familyId: string;
  /** La plantilla inicial de la plataforma: no se edita, se copia. */
  isPlatform: boolean;
  name: string;
  description: string | null;
  version: number;
  status: QuestionnaireTemplateStatus;
  questionCount: number;
  /** Borrador de la versión siguiente, si alguien la está preparando. */
  draftId: string | null;
  /** Clientes cuyo horario usa esta versión. */
  clientCount: number;
  publishedAt: string | null;
  updatedAt: string;
}

export interface QuestionnaireTemplate extends QuestionnaireTemplateSummary {
  questions: QuestionnaireQuestion[];
}

// -----------------------------------------------------------------------------
// Horario de cada cliente
// -----------------------------------------------------------------------------

export const DAY_OF_WEEK_LABELS = {
  1: 'lunes',
  2: 'martes',
  3: 'miércoles',
  4: 'jueves',
  5: 'viernes',
  6: 'sábado',
  7: 'domingo',
} as const;

export const questionnaireScheduleInputSchema = z.object({
  templateId: z.uuid({ error: 'Elegí el cuestionario.' }),
  dayOfWeek: intIn(1, 7, 'Elegí el día.'),
  sendTime: z
    .string({ error: 'Indicá la hora.' })
    .trim()
    .refine((v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v), { error: 'Escribí la hora como 08:00.' }),
  everyNWeeks: intIn(1, 8, 'La frecuencia va de cada semana a cada 8 semanas.').default(1),
  responseWindowHours: intIn(1, 336, 'El plazo va de 1 hora a 14 días (336 horas).').default(48),
  /** Desde cuándo corre; si falta, desde hoy. */
  startsOn: z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()
    .refine((v) => v == null || isRealDate(v), { error: 'La fecha no es válida.' }),
  isActive: z.boolean().default(true),
});
export type QuestionnaireScheduleInput = z.input<typeof questionnaireScheduleInputSchema>;
export type QuestionnaireScheduleData = z.output<typeof questionnaireScheduleInputSchema>;

export interface QuestionnaireSchedule {
  id: string;
  templateId: string;
  templateName: string;
  templateVersion: number;
  dayOfWeek: number;
  sendTime: string;
  everyNWeeks: number;
  responseWindowHours: number;
  startsOn: string;
  isActive: boolean;
  /** Próximo envío según el calendario (null si está pausado). */
  nextSendAt: string | null;
  updatedAt: string;
}

// -----------------------------------------------------------------------------
// Respuestas
// -----------------------------------------------------------------------------

export const RESPONSE_STATUS_LABELS = { pending: 'Por contestar', submitted: 'Contestado', expired: 'Sin contestar' } as const;
export type QuestionnaireResponseStatus = keyof typeof RESPONSE_STATUS_LABELS;

/** Valor de una respuesta: número (escala o número), texto, sí o no, o varias opciones. */
export type AnswerValue = number | string | boolean | string[] | null;

const answerValueSchema = z.union([z.number(), z.string().max(4000, { error: 'Es demasiado largo.' }), z.boolean(), z.array(z.string().max(100)).max(12), z.null()]);

export const questionnaireSubmitSchema = z.object({
  answers: z
    .array(z.object({ questionId: z.uuid({ error: 'La pregunta no es válida.' }), value: answerValueSchema }))
    .max(60, { error: 'Son demasiadas respuestas.' }),
});
export type QuestionnaireSubmit = z.infer<typeof questionnaireSubmitSchema>;

/** Cómo se guarda una respuesta en questionnaire_answers. */
export interface StoredAnswer {
  valueNumber: number | null;
  valueText: string | null;
  valueJson: string[] | null;
}

/** Convierte lo guardado al valor que ven la API y la web. */
export function answerFromStored(type: QuestionType, s: StoredAnswer): AnswerValue {
  switch (type) {
    case 'scale':
    case 'number':
      return s.valueNumber;
    case 'yes_no':
      return s.valueNumber == null ? null : s.valueNumber === 1;
    case 'multiple_choice':
      return s.valueJson;
    default:
      return s.valueText;
  }
}

const isBlank = (v: unknown) => v == null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);

/**
 * Revisa una respuesta contra su pregunta. Devuelve lo que se guarda (null si
 * quedó en blanco) o el mensaje de error. Lo usan la API y el formulario.
 */
export function checkAnswer(q: Pick<QuestionnaireQuestion, 'questionType' | 'scaleMin' | 'scaleMax' | 'options' | 'isRequired'>, raw: unknown): { stored: StoredAnswer | null } | { error: string } {
  if (isBlank(raw)) return q.isRequired ? { error: 'Esta pregunta es obligatoria.' } : { stored: null };
  const none: StoredAnswer = { valueNumber: null, valueText: null, valueJson: null };
  switch (q.questionType) {
    case 'scale': {
      const n = typeof raw === 'number' ? raw : Number(raw);
      const min = q.scaleMin ?? 1;
      const max = q.scaleMax ?? 10;
      if (!Number.isInteger(n) || n < min || n > max) return { error: `Elegí un número del ${min} al ${max}.` };
      return { stored: { ...none, valueNumber: n } };
    }
    case 'number': {
      const n = typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
      if (!Number.isFinite(n) || Math.abs(n) > 1_000_000) return { error: 'Escribí un número.' };
      return { stored: { ...none, valueNumber: Math.round(n * 100) / 100 } };
    }
    case 'yes_no': {
      if (typeof raw !== 'boolean') return { error: 'Respondé sí o no.' };
      return { stored: { ...none, valueNumber: raw ? 1 : 0 } };
    }
    case 'single_choice': {
      if (typeof raw !== 'string' || !(q.options ?? []).includes(raw)) return { error: 'Elegí una de las opciones.' };
      return { stored: { ...none, valueText: raw } };
    }
    case 'multiple_choice': {
      const opts = q.options ?? [];
      if (!Array.isArray(raw) || raw.some((v) => typeof v !== 'string' || !opts.includes(v))) return { error: 'Elegí entre las opciones.' };
      // En el orden de las opciones y sin repetir.
      return { stored: { ...none, valueJson: opts.filter((o) => (raw as string[]).includes(o)) } };
    }
    case 'text':
    case 'long_text': {
      if (typeof raw !== 'string') return { error: 'Escribí tu respuesta.' };
      const max = q.questionType === 'text' ? 300 : 4000;
      const text = raw.trim();
      if (text.length > max) return { error: `Es demasiado largo (máximo ${max} caracteres).` };
      return { stored: { ...none, valueText: text } };
    }
  }
}

export interface QuestionnaireResponseSummary {
  id: string;
  clientId: string;
  templateId: string;
  templateName: string;
  templateVersion: number;
  /** Lunes de la semana que evalúa. */
  periodStart: string;
  sentAt: string;
  dueAt: string;
  submittedAt: string | null;
  status: QuestionnaireResponseStatus;
  reviewedAt: string | null;
  reviewedByName: string | null;
  /** El cliente todavía puede contestarlo o corregirlo. */
  editable: boolean;
}

export interface QuestionnaireResponse extends QuestionnaireResponseSummary {
  questions: QuestionnaireQuestion[];
  /** Por id de pregunta. */
  answers: Record<string, AnswerValue>;
  /** Notas del profesional (no las ve el cliente). */
  professionalNotes: string | null;
}

/** Lo que ve el equipo en la pestaña del cliente. */
export interface QuestionnaireOverview {
  schedule: QuestionnaireSchedule | null;
  timeZone: string;
  /** El cuestionario más reciente del cliente. */
  latest: QuestionnaireResponseSummary | null;
  /** Contestados que nadie ha revisado. */
  toReview: number;
}

/** Lo que ve el cliente en el portal. */
export interface PortalQuestionnaire {
  /** El que tiene por contestar (o el que contestó y todavía puede corregir). */
  current: QuestionnaireResponse | null;
  nextSendAt: string | null;
  hasSchedule: boolean;
  timeZone: string;
}

export interface QuestionnaireReviewItem extends QuestionnaireResponseSummary {
  clientName: string;
}

export const questionnaireReviewSchema = z.object({ notes: optionalText(4000) });
export type QuestionnaireReviewInput = z.infer<typeof questionnaireReviewSchema>;

export const questionnaireHistoryQuerySchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type QuestionnaireHistoryQuery = z.infer<typeof questionnaireHistoryQuerySchema>;

export const questionnaireCompareQuerySchema = z.object({
  weeks: z.coerce.number().int().min(2).max(26).default(8),
});

/** Comparación de semanas: una columna por cuestionario, una fila por pregunta (por llave). */
export interface QuestionnaireComparison {
  questions: Pick<QuestionnaireQuestion, 'key' | 'prompt' | 'questionType' | 'scaleMin' | 'scaleMax'>[];
  responses: {
    id: string;
    periodStart: string;
    status: QuestionnaireResponseStatus;
    submittedAt: string | null;
    /** Por llave de pregunta. */
    answers: Record<string, AnswerValue>;
  }[];
}
