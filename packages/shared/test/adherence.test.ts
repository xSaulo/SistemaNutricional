import { describe, expect, it } from 'vitest';
import { addDaysIso, adherenceScore, checklistMarkSchema, dateInZone, daysBetween, type DayCounts, waterInputSchema, weekdayMondayZero } from '../src';

const zero: DayCounts = {
  mealsPlanned: 0,
  mealsDone: 0,
  supplementsPlanned: 0,
  supplementsDone: 0,
  waterGoalMl: 0,
  waterMl: 0,
  workoutsPlanned: 0,
  workoutsDone: 0,
};

describe('adherenceScore', () => {
  it('es null si no había nada planificado', () => {
    expect(adherenceScore(zero)).toBeNull();
    expect(adherenceScore({ ...zero, mealsDone: 3, waterMl: 500 })).toBeNull();
  });

  it('con solo comidas es la proporción de comidas cumplidas', () => {
    expect(adherenceScore({ ...zero, mealsPlanned: 5, mealsDone: 4 })).toBe(80);
    expect(adherenceScore({ ...zero, mealsPlanned: 3, mealsDone: 1 })).toBe(33.33);
  });

  it('pondera comidas, suplementos y agua', () => {
    // 0,6·1 + 0,15·0,5 + 0,25·0,5 = 0,8
    expect(adherenceScore({ ...zero, mealsPlanned: 4, mealsDone: 4, supplementsPlanned: 2, supplementsDone: 1, waterGoalMl: 2000, waterMl: 1000 })).toBe(80);
  });

  it('reparte el peso entre las partes que sí se planificaron', () => {
    // comidas 0,6 y agua 0,25: (0,6·0,5 + 0,25·1) / 0,85
    expect(adherenceScore({ ...zero, mealsPlanned: 2, mealsDone: 1, waterGoalMl: 1500, waterMl: 1500 })).toBe(64.71);
  });

  it('el agua de más no pasa de 100 % ni compensa otras partes', () => {
    expect(adherenceScore({ ...zero, waterGoalMl: 2000, waterMl: 5000 })).toBe(100);
    expect(adherenceScore({ ...zero, mealsPlanned: 2, mealsDone: 0, waterGoalMl: 2000, waterMl: 6000 })).toBe(29.41);
  });
});

describe('fechas del checklist', () => {
  it('weekdayMondayZero cuenta desde el lunes', () => {
    expect(weekdayMondayZero('2026-12-14')).toBe(0); // lunes
    expect(weekdayMondayZero('2026-12-20')).toBe(6); // domingo
  });

  it('suma días y cuenta días entre fechas, también entre meses', () => {
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysIso('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-12-01', '2027-01-01')).toBe(31);
  });

  it('dateInZone usa la zona de la organización', () => {
    const at = new Date('2026-12-17T03:00:00Z'); // 21:00 del 16 en Costa Rica
    expect(dateInZone('America/Costa_Rica', at)).toBe('2026-12-16');
    expect(dateInZone('UTC', at)).toBe('2026-12-17');
  });
});

describe('esquemas del checklist', () => {
  const id = '0193f6a0-0000-7000-8000-000000000001';
  it('marca una comida con opción y nota vacía', () => {
    const r = checklistMarkSchema.parse({ date: '2026-12-16', itemType: 'meal', refId: id, optionId: id, note: '  ' });
    expect(r).toMatchObject({ status: 'done', optionId: id, note: null });
  });

  it('un suplemento no lleva opción', () => {
    expect(checklistMarkSchema.safeParse({ date: '2026-12-16', itemType: 'supplement', refId: id, optionId: id }).success).toBe(false);
  });

  it('el agua va entre 50 y 3000 ml', () => {
    expect(waterInputSchema.safeParse({ date: '2026-12-16', quantityMl: 250 }).success).toBe(true);
    expect(waterInputSchema.safeParse({ date: '2026-12-16', quantityMl: 20 }).success).toBe(false);
    expect(waterInputSchema.safeParse({ date: '2026-02-30', quantityMl: 250 }).success).toBe(false);
  });
});
