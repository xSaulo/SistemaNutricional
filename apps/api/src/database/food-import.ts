import { FOOD_GROUP_CODES, type FoodGroupCode } from '@sn/shared';
import type { Client } from 'pg';

/**
 * Carga de una tabla de composición de alimentos (por ejemplo, la de INCAP) a la
 * base de la plataforma desde un CSV que trae quien tiene la licencia. El archivo
 * no va en el repositorio (D62). Cada fila se identifica por fuente y código de
 * la tabla: volver a cargar actualiza sin duplicar y nunca borra.
 *
 * Columnas (la primera fila es el encabezado, en cualquier orden):
 *   codigo, nombre, grupo, kcal, proteina, carbohidratos, grasa, fibra, azucares, sodio_mg
 * Obligatorias: codigo, nombre y kcal. Valores por 100 g de porción comestible.
 * Separador: coma, punto y coma o tabulador. Con punto y coma o tabulador se
 * acepta la coma decimal.
 */

export interface FoodImportRow {
  ref: string;
  name: string;
  group: FoodGroupCode | null;
  kcal: number;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  fiber: number | null;
  sugar: number | null;
  sodiumMg: number | null;
}

export interface FoodImportParse {
  rows: FoodImportRow[];
  errors: string[];
}

const COLUMNS = ['codigo', 'nombre', 'grupo', 'kcal', 'proteina', 'carbohidratos', 'grasa', 'fibra', 'azucares', 'sodio_mg'] as const;
type Column = (typeof COLUMNS)[number];
const REQUIRED: Column[] = ['codigo', 'nombre', 'kcal'];
const MAX: Partial<Record<Column, number>> = { kcal: 950, sodio_mg: 50000 };

export const SOURCE_PATTERN = /^[a-z0-9_]{2,40}$/;

/** Separa una línea de CSV respetando comillas dobles ("" dentro de comillas es una comilla). */
function splitLine(line: string, sep: string): string[] {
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
  return out.map((v) => v.trim());
}

function normalizeHeader(h: string): string {
  return h
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^\ufeff/, '')
    .trim();
}

export function parseFoodCsv(text: string): FoodImportParse {
  const lines = text.replace(/^\ufeff/, '').split(/\r?\n/);
  const headerLine = lines[0] ?? '';
  const sep = headerLine.includes('\t') ? '\t' : headerLine.includes(';') ? ';' : ',';
  const decimalComma = sep !== ',';
  const header = splitLine(headerLine, sep).map(normalizeHeader);
  const errors: string[] = [];
  const index = new Map<Column, number>();
  header.forEach((h, i) => {
    if ((COLUMNS as readonly string[]).includes(h)) index.set(h as Column, i);
  });
  const missing = REQUIRED.filter((c) => !index.has(c));
  if (missing.length) return { rows: [], errors: [`Faltan columnas en el encabezado: ${missing.join(', ')}.`] };

  const rows: FoodImportRow[] = [];
  const seen = new Set<string>();
  for (let n = 1; n < lines.length; n++) {
    const line = lines[n]!;
    if (!line.trim()) continue;
    const cells = splitLine(line, sep);
    const get = (c: Column) => {
      const i = index.get(c);
      return i === undefined ? '' : (cells[i] ?? '');
    };
    const lineErrors: string[] = [];
    const num = (c: Column): number | null => {
      const raw = get(c);
      if (raw === '' || raw.toLowerCase() === 'na' || raw === '-') return null;
      const v = Number(decimalComma ? raw.replace(',', '.') : raw);
      const max = MAX[c] ?? 100;
      if (!Number.isFinite(v) || v < 0 || v > max) {
        lineErrors.push(`${c} «${raw}» no es un número entre 0 y ${max}`);
        return null;
      }
      return v;
    };
    const ref = get('codigo');
    const name = get('nombre');
    const groupRaw = get('grupo');
    if (!ref) lineErrors.push('falta el código');
    else if (seen.has(ref)) lineErrors.push(`el código ${ref} está repetido`);
    if (!name) lineErrors.push('falta el nombre');
    else if (name.length > 200) lineErrors.push('el nombre es demasiado largo');
    let group: FoodGroupCode | null = null;
    if (groupRaw) {
      if ((FOOD_GROUP_CODES as readonly string[]).includes(groupRaw)) group = groupRaw as FoodGroupCode;
      else lineErrors.push(`el grupo «${groupRaw}» no existe (usá uno de: ${FOOD_GROUP_CODES.join(', ')})`);
    }
    const kcal = num('kcal');
    if (kcal === null && !lineErrors.some((e) => e.startsWith('kcal'))) lineErrors.push('faltan las kcal');
    const row: FoodImportRow = {
      ref,
      name,
      group,
      kcal: kcal ?? 0,
      protein: num('proteina'),
      carbs: num('carbohidratos'),
      fat: num('grasa'),
      fiber: num('fibra'),
      sugar: num('azucares'),
      sodiumMg: num('sodio_mg'),
    };
    if (lineErrors.length) errors.push(`Línea ${n + 1}: ${lineErrors.join('; ')}.`);
    else {
      seen.add(ref);
      rows.push(row);
    }
  }
  if (!rows.length && !errors.length) errors.push('El archivo no trae filas de alimentos.');
  return { rows, errors };
}

/**
 * Actualiza o agrega los alimentos de la fuente en una sola transacción, por
 * lotes. Debe correr con el dueño de la base (alimentos de la plataforma).
 */
export async function importFoods(client: Client, source: string, rows: readonly FoodImportRow[]): Promise<{ inserted: number; updated: number }> {
  if (!SOURCE_PATTERN.test(source)) throw new Error('La fuente debe ser un nombre corto en minúsculas, por ejemplo incap.');
  await client.query('BEGIN');
  try {
    await client.query(`CREATE TEMP TABLE import_foods (
      ref text PRIMARY KEY, grp text, name text, kcal numeric, protein numeric, carbs numeric, fat numeric,
      fiber numeric, sugar numeric, sodium numeric
    ) ON COMMIT DROP`);
    const BATCH = 1000;
    for (let i = 0; i < rows.length; i += BATCH) {
      const part = rows.slice(i, i + BATCH);
      const col = <K extends keyof FoodImportRow>(k: K) => part.map((r) => r[k]);
      await client.query(
        `INSERT INTO import_foods
         SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::numeric[], $5::numeric[], $6::numeric[], $7::numeric[], $8::numeric[], $9::numeric[], $10::numeric[])`,
        [col('ref'), col('group'), col('name'), col('kcal'), col('protein'), col('carbs'), col('fat'), col('fiber'), col('sugar'), col('sodiumMg')],
      );
    }
    const updated = await client.query(
      `UPDATE foods f SET
         food_group_id = g.id, name = s.name, kcal_100g = s.kcal, protein_g_100g = s.protein, carbs_g_100g = s.carbs,
         fat_g_100g = s.fat, fiber_g_100g = s.fiber, sugar_g_100g = s.sugar, sodium_mg_100g = s.sodium, updated_at = now()
       FROM import_foods s
       LEFT JOIN food_groups g ON g.organization_id IS NULL AND g.code = s.grp
       WHERE f.organization_id IS NULL AND f.source = $1 AND f.source_ref = s.ref`,
      [source],
    );
    const inserted = await client.query(
      `INSERT INTO foods (organization_id, food_group_id, name, source, source_ref, kcal_100g, protein_g_100g, carbs_g_100g, fat_g_100g,
                          fiber_g_100g, sugar_g_100g, sodium_mg_100g)
       SELECT NULL, g.id, s.name, $1, s.ref, s.kcal, s.protein, s.carbs, s.fat, s.fiber, s.sugar, s.sodium
       FROM import_foods s
       LEFT JOIN food_groups g ON g.organization_id IS NULL AND g.code = s.grp
       WHERE NOT EXISTS (SELECT 1 FROM foods f WHERE f.organization_id IS NULL AND f.source = $1 AND f.source_ref = s.ref)`,
      [source],
    );
    await client.query('COMMIT');
    return { inserted: inserted.rowCount ?? 0, updated: updated.rowCount ?? 0 };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}
