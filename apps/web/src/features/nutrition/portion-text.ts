import type { MealPlanItem } from '@sn/shared';
import { formatNumber } from '@/lib/format';

type ItemLike = Pick<MealPlanItem, 'foodId' | 'foodName' | 'description' | 'quantity' | 'unit' | 'portionId' | 'portionName' | 'grams'> &
  Partial<Pick<MealPlanItem, 'energyKcal' | 'proteinG' | 'carbsG' | 'fatG'>>;

const FRACTIONS: Array<[number, string]> = [
  [0.25, '¼'],
  [1 / 3, '⅓'],
  [0.5, '½'],
  [2 / 3, '⅔'],
  [0.75, '¾'],
];

/** 0,5 → «½», 1,5 → «1 ½», 2 → «2», 1,2 → «1,2». */
export function amountText(n: number): string {
  const whole = Math.floor(n + 1e-9);
  const rest = n - whole;
  if (rest < 1e-6) return String(whole);
  const f = FRACTIONS.find(([v]) => Math.abs(v - rest) < 0.01);
  if (f) return whole > 0 ? `${whole} ${f[1]}` : f[1];
  return formatNumber(n, 2);
}

/** Plural de una palabra en español: taza → tazas, unidad → unidades, luz → luces. */
function plural(word: string): string {
  if (/[aeiouáéó]$/i.test(word)) return `${word}s`;
  if (/z$/i.test(word)) return `${word.slice(0, -1)}ces`;
  if (/[dlnr]$/i.test(word)) return `${word}es`;
  return word;
}

const LEAD = /^(\d+)\s*\/\s*(\d+)|^(\d+(?:[.,]\d+)?)/;

/**
 * La medida casera con la cantidad ya multiplicada, para no mostrar «1 × 1 taza».
 * «1 taza» × 2 → «2 tazas»; «1/4 de unidad» × 2 → «½ de unidad»;
 * «1 onza (unas 23 unidades)» × 2 → «2 onzas (unas 46 unidades)».
 * Si la medida no empieza con un número, queda «2 × medida».
 */
export function portionText(quantity: number | null, portionName: string): string {
  const q = quantity ?? 1;
  if (Math.abs(q - 1) < 1e-9) return portionName;
  const m = LEAD.exec(portionName.trim());
  if (!m) return `${amountText(q)} × ${portionName}`;
  const lead = m[1] ? Number(m[1]) / Number(m[2]) : Number(m[3]!.replace(',', '.'));
  if (!(lead > 0)) return `${amountText(q)} × ${portionName}`;
  const total = q * lead;
  let rest = portionName.trim().slice(m[0].length).trim();
  // Números entre paréntesis («unas 23 unidades») crecen con la cantidad.
  rest = rest.replace(/\(([^)]*)\)/g, (_, inner: string) => `(${inner.replace(/\d+(?:[.,]\d+)?/g, (d) => amountText(Number(d.replace(',', '.')) * q))})`);
  if (total >= 1 && Math.abs(total - Math.round(total)) < 1e-6) {
    // «1/4 de unidad» × 4 → «1 unidad», no «1 de unidad».
    rest = rest.replace(/^de\s+/i, '');
  }
  if (total > 1 + 1e-9) {
    // Plural de las palabras antes de «de», «en» o un paréntesis: «unidad mediana» → «unidades medianas».
    const words = rest.split(' ');
    for (let i = 0; i < words.length; i++) {
      const w = words[i]!;
      if (/^(de|del|en|con|sin|a|al|\()/i.test(w)) break;
      words[i] = plural(w);
    }
    rest = words.join(' ');
  }
  return `${amountText(total)} ${rest}`.trim();
}

export interface ItemParts {
  /** Nombre del alimento o el texto libre. */
  food: string;
  /** «1 taza», «100 g» o vacío. */
  measure: string;
  /** Gramos de una medida casera, cuando se conocen. */
  grams: number | null;
  /** Indicación que acompaña la línea. */
  note: string | null;
}

/** Las partes de una línea del plan, para mostrarlas por separado. */
export function itemParts(i: ItemLike): ItemParts {
  if (!i.foodName) return { food: i.description ?? '', measure: '', grams: null, note: null };
  let measure = '';
  if (i.unit === 'portion' && i.portionName) measure = portionText(i.quantity, i.portionName);
  else if ((i.unit === 'g' || i.unit === 'ml') && i.quantity != null) measure = `${formatNumber(i.quantity, 1)} ${i.unit}`;
  return { food: i.foodName, measure, grams: i.unit === 'portion' ? i.grams : null, note: i.description || null };
}

/** «1 taza de arroz blanco cocido (158 g)». */
export function itemLabel(i: ItemLike): string {
  const p = itemParts(i);
  if (!i.foodName) return p.food;
  let text = p.measure ? `${p.measure} de ${p.food.toLowerCase()}` : p.food;
  if (p.grams != null) text += ` (${formatNumber(p.grams, 0)} g)`;
  if (p.note) text += `. ${p.note}`;
  return text;
}

const add = (a: number | null | undefined, b: number | null | undefined) => (a == null && b == null ? null : (a ?? 0) + (b ?? 0));

/**
 * Junta las líneas iguales de una opción (mismo alimento y medida, sin
 * indicación): dos veces «1 taza de arroz» se muestran como «2 tazas».
 * Solo cambia cómo se ve; los totales son los mismos.
 */
export function mergeItems<T extends ItemLike & { id: string }>(items: readonly T[]): T[] {
  const out: T[] = [];
  const byKey = new Map<string, number>();
  for (const i of items) {
    const key = i.foodId && !i.description && i.unit ? `${i.foodId}|${i.unit}|${i.portionId ?? ''}` : null;
    const at = key ? byKey.get(key) : undefined;
    if (key && at != null) {
      const prev = out[at]!;
      out[at] = {
        ...prev,
        quantity: add(prev.quantity, i.quantity),
        grams: add(prev.grams, i.grams),
        energyKcal: add(prev.energyKcal, i.energyKcal),
        proteinG: add(prev.proteinG, i.proteinG),
        carbsG: add(prev.carbsG, i.carbsG),
        fatG: add(prev.fatG, i.fatG),
      };
      continue;
    }
    if (key) byKey.set(key, out.length);
    out.push(i);
  }
  return out;
}
