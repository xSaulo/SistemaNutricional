import { describe, expect, it } from 'vitest';
import {
  exchangeNutrition,
  hasWeekday,
  itemGrams,
  itemNutrition,
  macroDistribution,
  mealPlanContentSchema,
  mealPlanItemInputSchema,
  sumNutrients,
} from '../src';

describe('itemGrams', () => {
  it('usa la cantidad tal cual en gramos y mililitros', () => {
    expect(itemGrams(150, 'g')).toBe(150);
    expect(itemGrams(250, 'ml')).toBe(250);
  });
  it('multiplica la medida casera', () => {
    expect(itemGrams(1.5, 'portion', 158)).toBe(237);
  });
  it('sin cantidad o sin gramos de la medida no hay gramos', () => {
    expect(itemGrams(null, 'g')).toBeNull();
    expect(itemGrams(2, 'portion', null)).toBeNull();
    expect(itemGrams(0, 'g')).toBeNull();
  });
});

describe('itemNutrition', () => {
  it('calcula el aporte por los gramos', () => {
    // Arroz blanco cocido: 130 kcal, 2,7 g proteína, 28,2 g carbohidratos, 0,3 g grasa por 100 g.
    expect(itemNutrition({ kcal100g: 130, protein100g: 2.7, carbs100g: 28.2, fat100g: 0.3 }, 150)).toEqual({
      energyKcal: 195,
      proteinG: 4.1,
      carbsG: 42.3,
      fatG: 0.5,
    });
  });
  it('un dato que falta cuenta como 0', () => {
    expect(itemNutrition({ kcal100g: 50, protein100g: null, carbs100g: null, fat100g: null }, 200).proteinG).toBe(0);
  });
});

describe('intercambios', () => {
  const groups = new Map([
    ['starch', { exchangeKcal: 80, exchangeProteinG: 3, exchangeCarbsG: 15, exchangeFatG: 1 }],
    ['protein', { exchangeKcal: 75, exchangeProteinG: 7, exchangeCarbsG: 0, exchangeFatG: 5 }],
  ]);
  it('suma porciones × valor del grupo e ignora grupos que no existen', () => {
    expect(exchangeNutrition({ starch: 2, protein: 1.5, other: 3 }, groups)).toEqual({ energyKcal: 272.5, proteinG: 16.5, carbsG: 30, fatG: 9.5 });
  });
  it('suma aportes', () => {
    expect(sumNutrients([{ energyKcal: 1, proteinG: 2 }, null, { energyKcal: 2, fatG: 1 }])).toEqual({ energyKcal: 3, proteinG: 2, carbsG: 0, fatG: 1 });
  });
  it('reparte la energía entre macronutrientes', () => {
    expect(macroDistribution({ proteinG: 100, carbsG: 200, fatG: 44.4 })).toEqual({ protein: 25, carbs: 50, fat: 25 });
    expect(macroDistribution({ proteinG: 0, carbsG: 0, fatG: 0 })).toBeNull();
  });
  it('lee la máscara de días', () => {
    expect(hasWeekday(127, 6)).toBe(true);
    expect(hasWeekday(1 + 4, 1)).toBe(false);
    expect(hasWeekday(1 + 4, 2)).toBe(true);
  });
});

describe('esquemas del plan', () => {
  it('pide alimento o descripción, cantidad y medida', () => {
    expect(mealPlanItemInputSchema.safeParse({}).success).toBe(false);
    expect(mealPlanItemInputSchema.safeParse({ description: 'Ensalada verde al gusto' }).success).toBe(true);
    const sinMedida = mealPlanItemInputSchema.safeParse({ foodId: '0190b7c4-6f4e-7c1a-8f00-000000000001', quantity: 1, unit: 'portion' });
    expect(sinMedida.success).toBe(false);
  });
  it('quita intercambios en cero y revisa fechas', () => {
    const r = mealPlanContentSchema.parse({ title: 'Plan', meals: [{ mealType: 'lunch', name: 'Almuerzo', exchanges: { starch: 2, fat: 0 } }] });
    expect(r.meals[0]?.exchanges).toEqual({ starch: 2 });
    expect(r.meals[0]?.daysOfWeek).toBe(127);
    expect(mealPlanContentSchema.safeParse({ title: 'Plan', validFrom: '2026-12-10', validTo: '2026-12-01' }).success).toBe(false);
    expect(mealPlanContentSchema.safeParse({ title: 'Plan', meals: [{ mealType: 'lunch', name: 'A', scheduledTime: '25:00' }] }).success).toBe(false);
  });
});
