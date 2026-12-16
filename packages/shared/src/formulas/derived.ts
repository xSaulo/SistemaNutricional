import type { ActivityLevel } from '../schemas/records';
import { ACTIVITY_FACTORS, bmi, type BmrFormula, bmrHarrisBenedict, bmrMifflinStJeor, bodyDensityDurninWomersley, bodyFatSiri, type Sex } from './body';

/** Pliegues de la fórmula de Durnin y Womersley. */
export const DURNIN_WOMERSLEY_SITES = ['biceps_skinfold', 'triceps_skinfold', 'subscapular_skinfold', 'suprailiac_skinfold'] as const;

export interface DerivedInput {
  /** Valores medidos en la sesión, por código de métrica. */
  values: Readonly<Record<string, number | undefined>>;
  sex: Sex | null;
  ageYears: number | null;
  activityLevel: ActivityLevel | null;
  bmrFormula: BmrFormula;
  /** Última talla conocida, si en esta sesión no se midió. */
  fallbackHeightCm?: number | null;
}

export interface DerivedValue {
  code: string;
  value: number;
  formulaCode: string;
}

export interface DerivedResult {
  values: DerivedValue[];
  /** Cálculos que no se pudieron hacer y por qué, para mostrarlo en pantalla. */
  skipped: Array<{ code: string; reason: string }>;
  /** La talla vino de una medición anterior. */
  usedFallbackHeight: boolean;
}

const round = (n: number) => Math.round(n * 10_000) / 10_000;

/**
 * Indicadores calculados de una sesión de medidas. No inventa datos: si falta
 * algo para una fórmula, la salta y dice qué faltó.
 */
export function computeDerived(input: DerivedInput): DerivedResult {
  const v = input.values;
  const out: DerivedValue[] = [];
  const skipped: DerivedResult['skipped'] = [];
  const add = (code: string, value: number, formulaCode: string) => {
    if (Number.isFinite(value)) out.push({ code, value: round(value), formulaCode });
  };

  const weight = v.weight;
  const measuredHeight = v.height;
  const height = measuredHeight ?? input.fallbackHeightCm ?? undefined;
  const usedFallbackHeight = measuredHeight === undefined && height !== undefined;
  const { sex, ageYears } = input;

  // IMC
  if (weight !== undefined && height !== undefined) add('bmi', bmi(weight, height), 'bmi');
  else if (weight !== undefined) skipped.push({ code: 'bmi', reason: 'Falta la talla.' });

  // Gasto energético basal y total
  if (weight !== undefined) {
    const missing = [height === undefined && 'la talla', !sex && 'el sexo biológico', ageYears == null && 'la fecha de nacimiento'].filter(Boolean);
    if (missing.length) {
      skipped.push({ code: 'bmr', reason: `Falta ${missing.join(', ')}.` });
    } else {
      const fn = input.bmrFormula === 'harris_benedict' ? bmrHarrisBenedict : bmrMifflinStJeor;
      const bmr = fn(sex!, weight, height!, ageYears!);
      add('bmr', bmr, input.bmrFormula);
      if (input.activityLevel) add('tdee', bmr * ACTIVITY_FACTORS[input.activityLevel], `${input.bmrFormula}*activity_${input.activityLevel}`);
      else skipped.push({ code: 'tdee', reason: 'Falta el nivel de actividad física en Objetivos y hábitos.' });
    }
  }

  // % de grasa por pliegues (Durnin-Womersley + Siri)
  const sites = DURNIN_WOMERSLEY_SITES.map((s) => v[s]);
  const sitesGiven = sites.filter((s) => s !== undefined).length;
  let fatPct: { value: number; source: string } | null = null;
  if (sitesGiven === 4) {
    if (!sex || ageYears == null) {
      skipped.push({ code: 'body_fat_pct_skinfolds', reason: 'Falta el sexo biológico o la fecha de nacimiento.' });
    } else {
      const density = bodyDensityDurninWomersley(
        sex,
        ageYears,
        sites.reduce<number>((a, b) => a + (b ?? 0), 0),
      );
      if (density == null) {
        skipped.push({ code: 'body_fat_pct_skinfolds', reason: 'La fórmula de Durnin y Womersley es para mayores de 17 años.' });
      } else {
        add('body_density', density, 'durnin_womersley');
        const pct = bodyFatSiri(density);
        add('body_fat_pct_skinfolds', pct, 'durnin_womersley+siri');
        fatPct = { value: pct, source: 'durnin_womersley+siri' };
      }
    }
  } else if (sitesGiven > 0) {
    skipped.push({ code: 'body_fat_pct_skinfolds', reason: 'Se necesitan los cuatro pliegues: bíceps, tríceps, subescapular y suprailíaco.' });
  }
  if (!fatPct && v.body_fat_pct !== undefined) fatPct = { value: v.body_fat_pct, source: 'measured' };

  // Masa grasa y masa libre de grasa
  if (fatPct && weight !== undefined) {
    const fat = (weight * fatPct.value) / 100;
    add('fat_mass_kg', fat, `fat_mass:${fatPct.source}`);
    add('lean_mass_kg', weight - fat, `lean_mass:${fatPct.source}`);
  }

  // Índices de circunferencias
  if (v.waist !== undefined && v.hip !== undefined && v.hip > 0) add('waist_hip_ratio', v.waist / v.hip, 'waist_hip_ratio');
  if (v.waist !== undefined && height !== undefined) add('waist_height_ratio', v.waist / height, 'waist_height_ratio');

  return { values: out, skipped, usedFallbackHeight };
}
