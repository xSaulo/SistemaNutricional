import { describe, expect, it } from 'vitest';
import { average, metricChange, progressReportQuerySchema, weeklyAdherence, type AdherenceDay } from '../src';

const day = (d: string, over: Partial<AdherenceDay> = {}): AdherenceDay => ({
  day: d,
  mealPlanId: null,
  mealsPlanned: 4,
  mealsDone: 2,
  supplementsPlanned: 0,
  supplementsDone: 0,
  waterGoalMl: 2000,
  waterMl: 1000,
  routineId: null,
  workoutsPlanned: 0,
  workoutsDone: 0,
  scorePct: 50,
  recorded: true,
  isToday: false,
  ...over,
});

describe('weeklyAdherence', () => {
  it('agrupa de lunes a domingo y no cuenta hoy', () => {
    // 2026-12-06 es domingo; 07 lunes; 14 lunes.
    const days = [
      day('2026-12-06', { scorePct: 100 }),
      day('2026-12-07', { scorePct: 80, workoutsPlanned: 1, workoutsDone: 1 }),
      day('2026-12-08', { scorePct: null, mealsPlanned: 0, mealsDone: 0, waterGoalMl: 0, waterMl: 0 }),
      day('2026-12-09', { scorePct: 40 }),
      day('2026-12-14', { scorePct: 10, isToday: true }),
    ];
    const { weeks, totals } = weeklyAdherence(days);
    expect(weeks.map((w) => w.weekStart)).toEqual(['2026-11-30', '2026-12-07', '2026-12-14']);
    expect(weeks[0]).toMatchObject({ days: 1, daysCounted: 1, averagePct: 100 });
    expect(weeks[1]).toMatchObject({ days: 3, daysCounted: 2, averagePct: 60, workoutsPlanned: 1, workoutsDone: 1, mealsPlanned: 8, mealsDone: 4 });
    expect(weeks[2]).toMatchObject({ days: 0, daysCounted: 0, averagePct: null });
    expect(totals).toMatchObject({ days: 4, daysCounted: 3, averagePct: 73.3, waterGoalMl: 6000, waterMl: 3000 });
  });

  it('sin días da semanas vacías y promedio null', () => {
    expect(weeklyAdherence([])).toEqual({ weeks: [], totals: expect.objectContaining({ days: 0, averagePct: null }) });
  });
});

describe('cálculos del reporte', () => {
  it('redondea el cambio a los decimales de la métrica', () => {
    expect(metricChange(82.4, 79.1, 1)).toBe(-3.3);
    expect(metricChange(0.91, 0.874, 2)).toBe(-0.04);
    expect(average([3, 4, 4])).toBe(3.7);
    expect(average([])).toBeNull();
  });

  it('valida el rango del reporte', () => {
    expect(progressReportQuerySchema.safeParse({ from: '2026-01-01', to: '2026-12-31' }).success).toBe(true);
    expect(progressReportQuerySchema.safeParse({ from: '2025-12-30', to: '2026-12-31' }).success).toBe(false);
    expect(progressReportQuerySchema.safeParse({ from: '2026-02-01', to: '2026-01-01' }).success).toBe(false);
  });
});
