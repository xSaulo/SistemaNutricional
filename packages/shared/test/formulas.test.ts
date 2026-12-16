import { describe, expect, it } from 'vitest';
import {
  ageAt,
  bmi,
  bmiCategory,
  bmrHarrisBenedict,
  bmrMifflinStJeor,
  bodyDensityDurninWomersley,
  bodyFatSiri,
  computeDerived,
  type DerivedInput,
} from '../src/formulas';
import { measurementInputSchema, seriesQuerySchema } from '../src/schemas/measurements';

describe('fórmulas corporales', () => {
  it('edad en años cumplidos', () => {
    expect(ageAt('1990-04-12', new Date('2026-04-11T12:00:00Z'))).toBe(35);
    expect(ageAt('1990-04-12', new Date('2026-04-12T12:00:00Z'))).toBe(36);
  });

  it('IMC y su clasificación solo para adultos', () => {
    expect(bmi(70, 175)).toBeCloseTo(22.857, 3);
    expect(bmiCategory(22.9, 30)).toBe('normal');
    expect(bmiCategory(18.4, 30)).toBe('underweight');
    expect(bmiCategory(30, 30)).toBe('obesity_1');
    expect(bmiCategory(41, 30)).toBe('obesity_3');
    expect(bmiCategory(22, 15)).toBeNull();
    expect(bmiCategory(22, null)).toBeNull();
  });

  it('Mifflin-St Jeor', () => {
    expect(bmrMifflinStJeor('male', 70, 175, 30)).toBeCloseTo(1648.75, 2);
    expect(bmrMifflinStJeor('female', 60, 165, 40)).toBeCloseTo(1270.25, 2);
  });

  it('Harris-Benedict revisada', () => {
    expect(bmrHarrisBenedict('male', 70, 175, 30)).toBeCloseTo(1695.667, 2);
    expect(bmrHarrisBenedict('female', 60, 165, 40)).toBeCloseTo(1340.383, 2);
  });

  it('Durnin-Womersley por banda de edad y Siri', () => {
    // Mujer de 36 años, suma de pliegues 47 mm: c = 1.1423, m = 0.0632
    const d = bodyDensityDurninWomersley('female', 36, 47)!;
    expect(d).toBeCloseTo(1.1423 - 0.0632 * Math.log10(47), 6);
    expect(bodyFatSiri(d)).toBeCloseTo(495 / d - 450, 6);
    // Hombre de 52 años usa la banda de 50 o más
    expect(bodyDensityDurninWomersley('male', 52, 40)).toBeCloseTo(1.1715 - 0.0779 * Math.log10(40), 6);
    expect(bodyDensityDurninWomersley('male', 16, 40)).toBeNull();
  });
});

describe('indicadores de una sesión', () => {
  const base: DerivedInput = { values: {}, sex: 'female', ageYears: 36, activityLevel: 'moderate', bmrFormula: 'mifflin_st_jeor' };
  const byCode = (r: ReturnType<typeof computeDerived>) => Object.fromEntries(r.values.map((v) => [v.code, v]));

  it('calcula todo lo que los datos permiten, con la fórmula usada', () => {
    const r = computeDerived({
      ...base,
      values: { weight: 65, height: 165, waist: 72, hip: 98, biceps_skinfold: 6, triceps_skinfold: 15, subscapular_skinfold: 12, suprailiac_skinfold: 14 },
    });
    const v = byCode(r);
    expect(v.bmi!.value).toBeCloseTo(23.8751, 4);
    expect(v.bmr!).toMatchObject({ value: 1340.25, formulaCode: 'mifflin_st_jeor' });
    expect(v.tdee!).toMatchObject({ value: 2077.3875, formulaCode: 'mifflin_st_jeor*activity_moderate' });
    expect(v.body_fat_pct_skinfolds!.formulaCode).toBe('durnin_womersley+siri');
    expect(v.fat_mass_kg!.formulaCode).toBe('fat_mass:durnin_womersley+siri');
    expect(v.fat_mass_kg!.value + v.lean_mass_kg!.value).toBeCloseTo(65, 3);
    expect(v.waist_hip_ratio!.value).toBeCloseTo(0.7347, 4);
    expect(v.waist_height_ratio!.value).toBeCloseTo(0.4364, 4);
    expect(r.skipped).toEqual([]);
    expect(r.usedFallbackHeight).toBe(false);
  });

  it('usa la última talla conocida si hoy no se midió', () => {
    const r = computeDerived({ ...base, values: { weight: 65 }, fallbackHeightCm: 165 });
    expect(byCode(r).bmi!.value).toBeCloseTo(23.8751, 4);
    expect(r.usedFallbackHeight).toBe(true);
  });

  it('dice qué faltó en vez de inventar', () => {
    const r = computeDerived({ ...base, sex: null, ageYears: null, activityLevel: null, values: { weight: 65, triceps_skinfold: 15 } });
    expect(r.values).toEqual([]);
    const reasons = Object.fromEntries(r.skipped.map((s) => [s.code, s.reason]));
    expect(reasons.bmi).toBe('Falta la talla.');
    expect(reasons.bmr).toContain('el sexo biológico');
    expect(reasons.body_fat_pct_skinfolds).toContain('cuatro pliegues');
  });

  it('sin nivel de actividad calcula el GEB pero no el gasto total', () => {
    const r = computeDerived({ ...base, activityLevel: null, values: { weight: 65, height: 165 } });
    expect(byCode(r).bmr).toBeDefined();
    expect(byCode(r).tdee).toBeUndefined();
    expect(r.skipped.map((s) => s.code)).toEqual(['tdee']);
  });

  it('masa grasa con el % medido por equipo cuando no hay pliegues', () => {
    const v = byCode(computeDerived({ ...base, values: { weight: 80, body_fat_pct: 25 } }));
    expect(v.fat_mass_kg).toMatchObject({ value: 20, formulaCode: 'fat_mass:measured' });
    expect(v.lean_mass_kg).toMatchObject({ value: 60, formulaCode: 'lean_mass:measured' });
  });

  it('Durnin-Womersley no aplica a menores de 17', () => {
    const r = computeDerived({
      ...base,
      ageYears: 15,
      values: { biceps_skinfold: 6, triceps_skinfold: 15, subscapular_skinfold: 12, suprailiac_skinfold: 14 },
    });
    expect(r.skipped[0]!.reason).toContain('mayores de 17');
  });
});

describe('formulario de medición', () => {
  it('acepta coma decimal y toma lo vacío como no medido', () => {
    const r = measurementInputSchema.parse({ measuredAt: '2026-06-01T10:00:00Z', values: { weight: '65,4', height: '', waist: 72 } });
    expect(r.values.weight).toBe(65.4);
    expect(r.values.height).toBeUndefined();
    expect('height' in r.values).toBe(true);
    expect(r.values.waist).toBe(72);
  });

  it('rechaza texto que no es número y fechas futuras', () => {
    expect(measurementInputSchema.safeParse({ measuredAt: '2026-06-01T10:00:00Z', values: { weight: 'abc' } }).success).toBe(false);
    expect(measurementInputSchema.safeParse({ measuredAt: new Date(Date.now() + 3 * 86400_000).toISOString(), values: {} }).success).toBe(false);
  });

  it('series: de 1 a 6 métricas sin repetir', () => {
    expect(seriesQuerySchema.parse({ metrics: 'weight, bmi,weight' }).metrics).toEqual(['weight', 'bmi']);
    expect(seriesQuerySchema.safeParse({ metrics: 'a,b,c,d,e,f,g' }).success).toBe(false);
    expect(seriesQuerySchema.safeParse({ metrics: 'weight', from: '2026-02-30' }).success).toBe(false);
  });
});
