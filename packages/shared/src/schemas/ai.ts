import { z } from 'zod';

/** Reglas de la IA de apoyo (D124 a D128). */
export const AI_RULES = {
  /** Días que puede cubrir un resumen de avance. */
  periods: [30, 60, 90] as const,
  defaultDays: 30,
  /** Largo máximo del borrador (generado o corregido). */
  contentMax: 12_000,
  /** Borradores por página en la ficha. */
  pageSize: 20,
  /** Pedidos por minuto desde una misma dirección (además del límite mensual del plan). */
  requestsPerMinute: 3,
} as const;

export const AI_FEATURES = {
  progress_summary: 'Resumen de avance',
  record_summary: 'Resumen del expediente',
  restriction_check: 'Revisión de restricciones del plan',
  plan_assist: 'Apoyo para armar el plan',
} as const;
export type AiFeature = keyof typeof AI_FEATURES;

export const AI_SUMMARY_STATUSES = {
  draft: 'Borrador',
  reviewed: 'Revisado',
  discarded: 'Descartado',
} as const;
export type AiSummaryStatus = keyof typeof AI_SUMMARY_STATUSES;

/** Aviso que acompaña todo lo que sale de la IA. */
export const AI_DISCLAIMER =
  'Borrador generado con inteligencia artificial a partir de los datos registrados. No es un diagnóstico: revisalo y corregilo antes de usarlo.';

export const aiProgressRequestSchema = z.object({
  days: z.coerce
    .number()
    .int()
    .refine((v) => (AI_RULES.periods as readonly number[]).includes(v), { error: 'Elegí 30, 60 o 90 días.' })
    .default(AI_RULES.defaultDays),
});
export type AiProgressRequest = z.infer<typeof aiProgressRequestSchema>;

export const aiSummaryUpdateSchema = z.object({
  contentMd: z
    .string({ error: 'Escribí el texto del resumen.' })
    .trim()
    .min(1, { error: 'El resumen no puede quedar vacío.' })
    .max(AI_RULES.contentMax, { error: `El resumen puede tener hasta ${AI_RULES.contentMax} caracteres.` }),
});
export type AiSummaryUpdate = z.infer<typeof aiSummaryUpdateSchema>;

export const aiSummariesQuerySchema = z.object({
  includeDiscarded: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .default(false),
  cursor: z.string().max(200).optional(),
});
export type AiSummariesQuery = z.infer<typeof aiSummariesQuerySchema>;

export interface AiSummary {
  id: string;
  clientId: string;
  feature: AiFeature;
  status: AiSummaryStatus;
  periodFrom: string | null;
  periodTo: string | null;
  contentMd: string;
  /** true si el profesional cambió el texto que devolvió la IA. */
  edited: boolean;
  /** Partes del expediente que se usaron (mediciones, cumplimiento, cuestionario). */
  sources: string[];
  model: string;
  createdAt: string;
  createdByName: string | null;
  reviewedAt: string | null;
  reviewedByName: string | null;
}

export interface AiSummaryPage {
  items: AiSummary[];
  nextCursor: string | null;
}

/** Lo que la ficha necesita saber antes de ofrecer el botón. */
export interface AiStatus {
  /** La instalación tiene un proveedor configurado. */
  enabled: boolean;
  /** El cliente dio su consentimiento vigente de apoyo con IA. */
  consent: boolean;
  usedThisMonth: number;
  monthlyLimit: number;
}

export const AI_SOURCE_LABELS: Record<string, string> = {
  measurements: 'Mediciones',
  adherence: 'Cumplimiento del plan',
  questionnaire: 'Cuestionario semanal',
};

/**
 * Bloques del texto que devuelve la IA. Solo títulos (## ), viñetas (- ) y
 * párrafos; la web los dibuja sin HTML.
 */
export type AiBlock = { type: 'heading'; text: string } | { type: 'list'; items: string[] } | { type: 'paragraph'; text: string };

export function parseAiText(md: string): AiBlock[] {
  const blocks: AiBlock[] = [];
  let paragraph: string[] = [];
  let list: string[] | null = null;
  const flush = () => {
    if (paragraph.length) blocks.push({ type: 'paragraph', text: paragraph.join(' ') });
    paragraph = [];
    if (list) blocks.push({ type: 'list', items: list });
    list = null;
  };
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trim().replace(/\*\*(.+?)\*\*/g, '$1');
    if (!line) {
      flush();
      continue;
    }
    const heading = /^#{1,6}\s+(.+)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ type: 'heading', text: heading[1]! });
      continue;
    }
    const item = /^(?:[-*•]|\d+[.)])\s+(.+)$/.exec(line);
    if (item) {
      if (paragraph.length) {
        blocks.push({ type: 'paragraph', text: paragraph.join(' ') });
        paragraph = [];
      }
      (list ??= []).push(item[1]!);
      continue;
    }
    if (list) {
      blocks.push({ type: 'list', items: list });
      list = null;
    }
    paragraph.push(line);
  }
  flush();
  return blocks;
}
