import { z } from 'zod';

/**
 * Guías para el cliente (D94 a D97): cómo pesar alimentos, medir porciones con
 * tazas, medidas caseras y la mano, y el agua del día. El texto se escribe con
 * un formato sencillo (ver `parseGuide`) y puede llevar las ilustraciones de
 * la plataforma.
 */

export const LEARNING_CATEGORIES = ['food_weighing', 'portion_guide', 'hydration', 'training', 'general'] as const;
export type LearningCategory = (typeof LEARNING_CATEGORIES)[number];

export const LEARNING_CATEGORY_LABELS: Record<LearningCategory, string> = {
  food_weighing: 'Pesar alimentos',
  portion_guide: 'Medir porciones',
  hydration: 'Agua',
  training: 'Entrenamiento',
  general: 'General',
};

/** Ilustraciones que trae la aplicación (dibujos, sin archivos). */
export const GUIDE_ILLUSTRATIONS = {
  balanza: 'Balanza de cocina con un plato',
  tara: 'Balanza en cero con el botón de tara',
  tazas: 'Tazas medidoras',
  cucharas: 'Cucharas medidoras',
  'mano-palma': 'Palma de la mano',
  'mano-puno': 'Puño cerrado',
  'mano-ahuecada': 'Mano ahuecada',
  pulgar: 'Pulgar',
  vaso: 'Vaso y botella de agua',
  plato: 'Plato dividido en partes',
} as const;
export type GuideIllustration = keyof typeof GUIDE_ILLUSTRATIONS;

export const isGuideIllustration = (v: string): v is GuideIllustration => Object.prototype.hasOwnProperty.call(GUIDE_ILLUSTRATIONS, v);

/** Cuántas guías propias puede tener una organización. */
export const LEARNING_RESOURCES_MAX = 100;

// -----------------------------------------------------------------------------
// Formato del texto
// -----------------------------------------------------------------------------

export interface GuideText {
  text: string;
  bold: boolean;
}

export type GuideBlock =
  | { type: 'heading'; level: 2 | 3; content: GuideText[] }
  | { type: 'paragraph'; content: GuideText[] }
  | { type: 'list'; ordered: boolean; items: GuideText[][] }
  | { type: 'tip'; content: GuideText[] }
  | { type: 'table'; header: GuideText[][]; rows: GuideText[][][] }
  | { type: 'illustration'; key: GuideIllustration; caption: string };

export interface GuideParseResult {
  blocks: GuideBlock[];
  /** Problemas por línea (contando desde 1), por ejemplo una ilustración que no existe. */
  problems: { line: number; message: string }[];
}

/** `**negrita**`; lo demás es texto tal cual. */
export function parseGuideInline(text: string): GuideText[] {
  const out: GuideText[] = [];
  const re = /\*\*(.+?)\*\*/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), bold: false });
    out.push({ text: m[1]!, bold: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), bold: false });
  return out;
}

const ILLUSTRATION_RE = /^!\[([^\]]*)\]\(ilustracion:([a-z-]+)\)$/;
const TABLE_SEPARATOR_RE = /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/;

const tableCells = (line: string) =>
  line
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => parseGuideInline(c.trim()));

/**
 * Lee el formato de las guías, línea por línea:
 * `## Título`, `### Subtítulo`, listas con `- ` o `1. `, consejos con `> `,
 * tablas con `| a | b |` (la primera fila es el encabezado), `**negrita**` y
 * una ilustración sola en su línea: `![texto](ilustracion:balanza)`.
 * Un renglón vacío separa párrafos. No hay HTML ni enlaces.
 */
export function parseGuide(source: string): GuideParseResult {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: GuideBlock[] = [];
  const problems: GuideParseResult['problems'] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!.trim();
    if (!line) {
      i++;
      continue;
    }
    const heading = /^(#{2,3})\s+(.+)$/.exec(line);
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1]!.length as 2 | 3, content: parseGuideInline(heading[2]!) });
      i++;
      continue;
    }
    if (line.startsWith('![')) {
      const ill = ILLUSTRATION_RE.exec(line);
      const key = ill?.[2] ?? '';
      if (ill && isGuideIllustration(key)) {
        blocks.push({ type: 'illustration', key, caption: ill[1]!.trim() || GUIDE_ILLUSTRATIONS[key] });
      } else {
        problems.push({ line: i + 1, message: ill ? `No existe la ilustración «${key}».` : 'La ilustración se escribe así: ![texto](ilustracion:balanza).' });
      }
      i++;
      continue;
    }
    if (/^[-*]\s+/.test(line) || /^\d+[.)]\s+/.test(line)) {
      const ordered = /^\d/.test(line);
      const re = ordered ? /^\d+[.)]\s+(.*)$/ : /^[-*]\s+(.*)$/;
      const items: GuideText[][] = [];
      while (i < lines.length) {
        const m = re.exec(lines[i]!.trim());
        if (!m) break;
        items.push(parseGuideInline(m[1]!));
        i++;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }
    if (line.startsWith('>')) {
      const parts: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith('>')) {
        parts.push(lines[i]!.trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'tip', content: parseGuideInline(parts.join(' ').trim()) });
      continue;
    }
    if (line.startsWith('|')) {
      const rows: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith('|')) {
        rows.push(lines[i]!.trim());
        i++;
      }
      const [head, ...rest] = rows;
      const body = rest.filter((r) => !TABLE_SEPARATOR_RE.test(r));
      const header = tableCells(head!);
      blocks.push({
        type: 'table',
        header,
        rows: body.map((r) => {
          const cells = tableCells(r);
          // Cada fila con tantas celdas como el encabezado.
          while (cells.length < header.length) cells.push([]);
          return cells.slice(0, header.length);
        }),
      });
      continue;
    }
    const parts: string[] = [];
    while (i < lines.length) {
      const l = lines[i]!.trim();
      if (!l || /^(#{2,3}\s|[-*]\s|\d+[.)]\s|>|\||!\[)/.test(l)) break;
      parts.push(l);
      i++;
    }
    blocks.push({ type: 'paragraph', content: parseGuideInline(parts.join(' ')) });
  }
  return { blocks, problems };
}

/** Texto plano de la guía (para buscar o para un resumen). */
export function guidePlainText(blocks: readonly GuideBlock[]): string {
  const t = (c: GuideText[]) => c.map((x) => x.text).join('');
  return blocks
    .map((b) => {
      switch (b.type) {
        case 'heading':
        case 'paragraph':
        case 'tip':
          return t(b.content);
        case 'list':
          return b.items.map(t).join(' ');
        case 'table':
          return [b.header, ...b.rows].map((r) => r.map(t).join(' ')).join(' ');
        case 'illustration':
          return b.caption;
      }
    })
    .join(' ');
}

// -----------------------------------------------------------------------------
// Guías
// -----------------------------------------------------------------------------

export interface LearningResourceSummary {
  id: string;
  category: LearningCategory;
  title: string;
  summary: string | null;
  /** De la plataforma: nadie la edita; se copia para ajustarla. */
  isPlatform: boolean;
  isPublished: boolean;
  /** Si es una copia, la guía de la plataforma que reemplaza. */
  basedOnId: string | null;
  /** Solo en las de la plataforma: la copia propia que la reemplaza en el portal. */
  replacedById: string | null;
  sortOrder: number;
  updatedAt: string;
}

export interface LearningResource extends LearningResourceSummary {
  bodyMd: string;
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: 'Es demasiado largo.' })
    .nullish()
    .transform((v) => (v ? v : null));

export const learningResourceInputSchema = z.object({
  category: z.enum(LEARNING_CATEGORIES, { error: 'Elegí un tema.' }),
  title: z.string().trim().min(1, { error: 'Escribí un título.' }).max(120, { error: 'Es demasiado largo.' }),
  summary: optionalText(300),
  bodyMd: z
    .string()
    .trim()
    .min(1, { error: 'Escribí el contenido.' })
    .max(20000, { error: 'Es demasiado largo (hasta 20 000 caracteres).' })
    .superRefine((v, ctx) => {
      const { problems } = parseGuide(v);
      if (problems.length) ctx.addIssue({ code: 'custom', message: `Línea ${problems[0]!.line}: ${problems[0]!.message}` });
    }),
  isPublished: z.boolean().default(false),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
});
export type LearningResourceInput = z.infer<typeof learningResourceInputSchema>;
