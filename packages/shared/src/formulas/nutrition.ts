/**
 * Cálculos de los planes alimenticios: aporte de cada alimento según los
 * gramos indicados y aporte de los intercambios (porciones por grupo).
 *
 * Versión 1: los valores por 100 g vienen de la tabla de composición de cada
 * alimento; los mililitros se cuentan como gramos (densidad 1).
 */

export const NUTRITION_FORMULA_VERSION = '1';

export interface Nutrients {
  energyKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface FoodComposition {
  kcal100g: number | null;
  protein100g: number | null;
  carbs100g: number | null;
  fat100g: number | null;
}

export interface ExchangeValues {
  exchangeKcal: number | null;
  exchangeProteinG: number | null;
  exchangeCarbsG: number | null;
  exchangeFatG: number | null;
}

export const ZERO_NUTRIENTS: Nutrients = Object.freeze({ energyKcal: 0, proteinG: 0, carbsG: 0, fatG: 0 });

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Gramos de una línea del plan: cantidad × gramos de la medida casera, o la
 * cantidad tal cual si viene en gramos o mililitros. Sin cantidad no hay gramos.
 */
export function itemGrams(quantity: number | null | undefined, unit: 'g' | 'ml' | 'portion' | null | undefined, portionGrams?: number | null): number | null {
  if (quantity == null || !Number.isFinite(quantity) || quantity <= 0) return null;
  if (unit === 'g' || unit === 'ml') return round1(quantity);
  if (unit === 'portion' && portionGrams != null && portionGrams > 0) return round1(quantity * portionGrams);
  return null;
}

/** Aporte de un alimento para los gramos dados. Un dato que falta en la tabla cuenta como 0. */
export function itemNutrition(food: FoodComposition, grams: number): Nutrients {
  const f = grams / 100;
  return {
    energyKcal: round1((food.kcal100g ?? 0) * f),
    proteinG: round1((food.protein100g ?? 0) * f),
    carbsG: round1((food.carbs100g ?? 0) * f),
    fatG: round1((food.fat100g ?? 0) * f),
  };
}

/** Suma de aportes. Los valores que faltan no suman. */
export function sumNutrients(list: readonly ({ [K in keyof Nutrients]?: number | null } | null | undefined)[]): Nutrients {
  const t = { energyKcal: 0, proteinG: 0, carbsG: 0, fatG: 0 };
  for (const n of list) {
    if (!n) continue;
    t.energyKcal += n.energyKcal ?? 0;
    t.proteinG += n.proteinG ?? 0;
    t.carbsG += n.carbsG ?? 0;
    t.fatG += n.fatG ?? 0;
  }
  return { energyKcal: round1(t.energyKcal), proteinG: round1(t.proteinG), carbsG: round1(t.carbsG), fatG: round1(t.fatG) };
}

/** Aporte de los intercambios de un tiempo de comida: porciones × valor del grupo. */
export function exchangeNutrition(exchanges: Readonly<Record<string, number>>, groups: ReadonlyMap<string, ExchangeValues>): Nutrients {
  return sumNutrients(
    Object.entries(exchanges).map(([code, portions]) => {
      const g = groups.get(code);
      if (!g || !Number.isFinite(portions)) return null;
      return {
        energyKcal: (g.exchangeKcal ?? 0) * portions,
        proteinG: (g.exchangeProteinG ?? 0) * portions,
        carbsG: (g.exchangeCarbsG ?? 0) * portions,
        fatG: (g.exchangeFatG ?? 0) * portions,
      };
    }),
  );
}

/** Kilocalorías por gramo de cada macronutriente (Atwater). */
export const KCAL_PER_GRAM = { protein: 4, carbs: 4, fat: 9 } as const;

/** Reparto de la energía entre macronutrientes, en porcentaje. Null si no hay energía. */
export function macroDistribution(n: Pick<Nutrients, 'proteinG' | 'carbsG' | 'fatG'>): { protein: number; carbs: number; fat: number } | null {
  const p = n.proteinG * KCAL_PER_GRAM.protein;
  const c = n.carbsG * KCAL_PER_GRAM.carbs;
  const f = n.fatG * KCAL_PER_GRAM.fat;
  const total = p + c + f;
  if (total <= 0) return null;
  return { protein: Math.round((p / total) * 100), carbs: Math.round((c / total) * 100), fat: Math.round((f / total) * 100) };
}

/** Días de la semana como máscara: lunes = 1 ... domingo = 64. Todos = 127. */
export const WEEKDAY_BITS = [1, 2, 4, 8, 16, 32, 64] as const;
export const ALL_DAYS = 127;

/** ¿El día (0 = lunes ... 6 = domingo) está en la máscara? */
export function hasWeekday(mask: number, weekdayMondayZero: number): boolean {
  const bit = WEEKDAY_BITS[weekdayMondayZero];
  return bit !== undefined && (mask & bit) !== 0;
}
