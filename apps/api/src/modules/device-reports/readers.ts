import type { DeviceReportExtracted } from '@sn/shared';

/**
 * Lectores de reportes de InBody. No dependen de la base: reciben el texto (o
 * las líneas del PDF) y devuelven valores con los códigos de metric_definitions.
 * Lo que devuelven siempre pasa por la revisión del profesional.
 */

export class ReaderError extends Error {}

type Unit = 'kg' | 'cm' | 'L' | '%' | 'kcal' | 'level' | 'pts';

interface Field {
  code: string;
  unit: Unit;
  /** Etiquetas sin tildes y en minúscula, en español y en inglés. */
  labels: string[];
}

export const INBODY_FIELDS: Field[] = [
  { code: 'weight', unit: 'kg', labels: ['peso', 'weight'] },
  { code: 'height', unit: 'cm', labels: ['estatura', 'talla', 'altura', 'height'] },
  {
    code: 'muscle_mass_kg',
    unit: 'kg',
    labels: ['masa musculo esqueletica', 'masa muscular esqueletica', 'masa del musculo esqueletico', 'skeletal muscle mass', 'mme', 'smm'],
  },
  {
    code: 'body_fat_pct',
    unit: '%',
    labels: ['porcentaje de grasa corporal', 'pgc', 'percent body fat', 'pbf', '% de grasa corporal', 'grasa corporal %'],
  },
  { code: 'total_body_water_l', unit: 'L', labels: ['agua corporal total', 'total body water', 'act', 'tbw'] },
  { code: 'visceral_fat_level', unit: 'level', labels: ['nivel de grasa visceral', 'visceral fat level', 'grasa visceral', 'vfl'] },
  { code: 'bmr_device', unit: 'kcal', labels: ['tasa metabolica basal', 'metabolismo basal', 'basal metabolic rate', 'tmb', 'bmr'] },
  { code: 'inbody_score', unit: 'pts', labels: ['puntuacion inbody', 'puntaje inbody', 'inbody score'] },
];

const LB_TO_KG = 0.45359237;

export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "1,520" en un campo de miles es 1520; "70,5" es 70.5. */
function toNumber(raw: string, unit: Unit): number | null {
  let s = raw;
  if (unit === 'kcal' && /^\d{1,2}[.,]\d{3}$/.test(s)) s = s.replace(/[.,]/, '');
  s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function round(n: number, decimals = 1): number {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

/** Pasa a la unidad del catálogo lo que viene en libras o pulgadas. */
function convert(field: Field, value: number, unitText: string | undefined, warnings: string[]): number | null {
  const u = (unitText ?? '').toLowerCase();
  if ((field.unit === 'kg' || field.unit === 'L') && (u === 'lb' || u === 'lbs')) {
    warnings.push(`El reporte trae ${field.code === 'total_body_water_l' ? 'el agua' : 'el peso'} en libras; se pasó a ${field.unit === 'L' ? 'litros' : 'kilos'}.`);
    return round(value * LB_TO_KG);
  }
  if (field.unit === 'cm' && (u === 'in' || u === 'inch')) {
    warnings.push('El reporte trae la talla en pulgadas; se pasó a centímetros.');
    return round(value * 2.54);
  }
  if (field.unit === 'cm' && u === 'm' && value < 3) return round(value * 100);
  return value;
}

/** Ningún campo es negativo: así «control de peso -3,2» no pasa por peso. */
const NUMBER = String.raw`(\d+(?:[.,]\d+)?)`;
const UNIT = String.raw`(kg|lbs|lb|cm|in|l|%|kcal|m)?`;
/** Unidad entre paréntesis después de la etiqueta («Peso (kg)») y palabras de relleno. */
const FILLER = String.raw`\s*(?:\((kg|lbs|lb|cm|in|l|%|kcal)\))?(?:\s*(?:nivel|level|:|=))*\s*`;

function lineMatcher(field: Field): RegExp {
  const labels = field.labels.map(escape).join('|');
  // «área de grasa visceral» es otra medida (cm²), no el nivel.
  return new RegExp(String.raw`(?:^|\s)(?<!area de )(?<!area )(?:${labels})${FILLER}${NUMBER}\s*${UNIT}(?![a-z])`);
}

const MATCHERS = INBODY_FIELDS.map((f) => [f, lineMatcher(f)] as const);

function pad(n: string | number): string {
  return String(n).padStart(2, '0');
}

/**
 * Busca la fecha y hora de la prueba. Acepta 2026.12.10 09:15, 2026-12-10 09:15,
 * 10/12/2026 09:15 (día primero) y 20261210091500 (como exporta LookinBody).
 */
export function findDateTime(text: string, warnings: string[]): string | null {
  const iso = /(\d{4})[./-](\d{1,2})[./-](\d{1,2})\.?\s*(?:(\d{1,2}):(\d{2}))?/.exec(text);
  if (iso) return build(iso[1]!, iso[2]!, iso[3]!, iso[4], iso[5]);
  const dmy = /(\d{1,2})[./-](\d{1,2})[./-](\d{4})\s*(?:(\d{1,2}):(\d{2}))?/.exec(text);
  if (dmy) {
    const [a, b] = [Number(dmy[1]), Number(dmy[2])];
    if (a <= 12 && b <= 12 && a !== b) warnings.push('La fecha del reporte se leyó como día/mes/año; revisala.');
    return a > 12 || b <= 12 ? build(dmy[3]!, dmy[2]!, dmy[1]!, dmy[4], dmy[5]) : build(dmy[3]!, dmy[1]!, dmy[2]!, dmy[4], dmy[5]);
  }
  const compact = /\b(20\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\b/.exec(text);
  if (compact) return build(compact[1]!, compact[2]!, compact[3]!, compact[4], compact[5]);
  return null;
}

function build(y: string, m: string, d: string, hh?: string, mm?: string): string | null {
  const month = Number(m);
  const day = Number(d);
  const hour = hh === undefined ? 12 : Number(hh);
  const minute = mm === undefined ? 0 : Number(mm);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  const date = new Date(Date.UTC(Number(y), month - 1, day));
  if (date.getUTCDate() !== day) return null;
  return `${y}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}`;
}

/** Lee las líneas de texto de la hoja de resultados de InBody. */
export function readInbodyLines(lines: string[]): DeviceReportExtracted {
  const warnings: string[] = [];
  const values: Record<string, number> = {};
  const normalized = lines.map(normalize).filter(Boolean);
  if (normalized.length === 0) {
    return {
      values,
      measuredAtLocal: null,
      warnings: ['El PDF no tiene texto que se pueda leer (puede ser una imagen escaneada). Anotá los valores mirando el reporte.'],
    };
  }
  for (const line of normalized) {
    for (const [field, re] of MATCHERS) {
      if (values[field.code] !== undefined) continue;
      const m = re.exec(line);
      if (!m) continue;
      const n = toNumber(m[2]!, field.unit);
      if (n === null) continue;
      const v = convert(field, n, m[1] ?? m[3], warnings);
      if (v !== null) values[field.code] = v;
    }
  }
  const dateLine = normalized.find((l) => /fecha|date|test/.test(l) && findDateTime(l, []) !== null);
  const measuredAtLocal = findDateTime(dateLine ?? normalized.join('\n'), warnings);
  if (Object.keys(values).length === 0) warnings.push('No encontramos valores de InBody en este PDF. Anotá los valores mirando el reporte.');
  if (!measuredAtLocal) warnings.push('No encontramos la fecha de la prueba; revisala.');
  return { values, measuredAtLocal, warnings };
}

/** Separa una línea de CSV respetando comillas. */
function splitCsv(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

/** ¿Parece el CSV de LookinBody? (texto con encabezados de InBody). */
export function looksLikeCsv(buf: Buffer): boolean {
  if (buf.includes(0)) return false;
  const head = normalize(buf.subarray(0, 4096).toString('utf8').split(/\r?\n/)[0] ?? '');
  return /[,;\t]/.test(head) && INBODY_FIELDS.some((f) => f.labels.some((l) => l.length > 3 && head.includes(l)));
}

/**
 * Lee el CSV que exporta LookinBody. Solo acepta una medición: un archivo con
 * varias puede traer datos de otras personas y no se guarda.
 */
export function readLookinBodyCsv(text: string): DeviceReportExtracted {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '');
  if (lines.length < 2) throw new ReaderError('El archivo no trae ninguna medición.');
  const header = lines[0]!;
  const sep = [',', ';', '\t'].sort((a, b) => header.split(b).length - header.split(a).length)[0]!;
  const rows = lines.slice(1);
  if (rows.length > 1) {
    throw new ReaderError(`El archivo trae ${rows.length} mediciones. Exportá desde LookinBody solo la de este cliente.`);
  }
  const cols = splitCsv(header, sep).map((c) => normalize(c));
  const cells = splitCsv(rows[0]!, sep);
  const warnings: string[] = [];
  const values: Record<string, number> = {};
  let measuredAtLocal: string | null = null;
  cols.forEach((col, i) => {
    const raw = cells[i] ?? '';
    if (raw === '' || raw === '-') return;
    const unitMatch = /\(([a-z%]+)\)/.exec(col);
    const name = col.replace(/\(.*?\)/g, '').trim();
    if (/date|fecha/.test(name)) {
      measuredAtLocal ??= findDateTime(raw, warnings);
      return;
    }
    const field = INBODY_FIELDS.find((f) => f.labels.includes(name));
    if (!field || values[field.code] !== undefined) return;
    const n = toNumber(raw.replace(/[a-z%]+$/i, '').trim(), field.unit);
    if (n === null) return;
    const v = convert(field, n, unitMatch?.[1] ?? /[a-z]+$/i.exec(raw)?.[0], warnings);
    if (v !== null) values[field.code] = v;
  });
  if (Object.keys(values).length === 0) warnings.push('No encontramos valores de InBody en este archivo. Anotá los valores mirando el reporte.');
  if (!measuredAtLocal) warnings.push('No encontramos la fecha de la prueba; revisala.');
  return { values, measuredAtLocal, warnings };
}
