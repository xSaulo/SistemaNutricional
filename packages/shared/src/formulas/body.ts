/**
 * Fórmulas de composición corporal y gasto energético.
 *
 * Cada resultado se guarda con su `formulaCode`. Si una fórmula cambia, se
 * agrega con otro código y se sube `FORMULA_SET_VERSION`: las mediciones viejas
 * conservan la fórmula con la que se calcularon.
 */

export const FORMULA_SET_VERSION = '1';

export type Sex = 'female' | 'male';

/** Edad en años cumplidos a una fecha. */
export function ageAt(birthDate: string, at: Date): number {
  const [y, m, d] = birthDate.split('-').map(Number) as [number, number, number];
  let age = at.getUTCFullYear() - y;
  const month = at.getUTCMonth() + 1;
  if (month < m || (month === m && at.getUTCDate() < d)) age--;
  return age;
}

/** Índice de masa corporal: kg / m². */
export function bmi(weightKg: number, heightCm: number): number {
  const m = heightCm / 100;
  return weightKg / (m * m);
}

export type BmiCategory = 'underweight' | 'normal' | 'overweight' | 'obesity_1' | 'obesity_2' | 'obesity_3';

export const BMI_CATEGORY_LABELS: Record<BmiCategory, string> = {
  underweight: 'Bajo peso',
  normal: 'Peso normal',
  overweight: 'Sobrepeso',
  obesity_1: 'Obesidad grado I',
  obesity_2: 'Obesidad grado II',
  obesity_3: 'Obesidad grado III',
};

/**
 * Clasificación de la OMS para adultos (18 años o más). En menores el IMC se
 * interpreta con percentiles por edad y sexo, que no están en esta versión.
 */
export function bmiCategory(value: number, ageYears: number | null): BmiCategory | null {
  if (ageYears == null || ageYears < 18) return null;
  if (value < 18.5) return 'underweight';
  if (value < 25) return 'normal';
  if (value < 30) return 'overweight';
  if (value < 35) return 'obesity_1';
  if (value < 40) return 'obesity_2';
  return 'obesity_3';
}

/** Gasto energético basal de Mifflin-St Jeor (1990), en kcal/día. */
export function bmrMifflinStJeor(sex: Sex, weightKg: number, heightCm: number, ageYears: number): number {
  return 10 * weightKg + 6.25 * heightCm - 5 * ageYears + (sex === 'male' ? 5 : -161);
}

/** Gasto energético basal de Harris-Benedict revisada (Roza y Shizgal, 1984), en kcal/día. */
export function bmrHarrisBenedict(sex: Sex, weightKg: number, heightCm: number, ageYears: number): number {
  return sex === 'male' ? 88.362 + 13.397 * weightKg + 4.799 * heightCm - 5.677 * ageYears : 447.593 + 9.247 * weightKg + 3.098 * heightCm - 4.33 * ageYears;
}

export const BMR_FORMULAS = {
  mifflin_st_jeor: 'Mifflin-St Jeor',
  harris_benedict: 'Harris-Benedict (revisada)',
} as const;
export type BmrFormula = keyof typeof BMR_FORMULAS;

/** Factores de actividad física para pasar del basal al gasto total. */
export const ACTIVITY_FACTORS = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
} as const;

/**
 * Coeficientes de Durnin y Womersley (1974) para la densidad corporal con la
 * suma de cuatro pliegues (bíceps, tríceps, subescapular y suprailíaco):
 * densidad = c − m · log10(suma en mm).
 */
const DURNIN_WOMERSLEY: Record<Sex, Array<{ from: number; c: number; m: number }>> = {
  male: [
    { from: 17, c: 1.162, m: 0.063 },
    { from: 20, c: 1.1631, m: 0.0632 },
    { from: 30, c: 1.1422, m: 0.0544 },
    { from: 40, c: 1.162, m: 0.07 },
    { from: 50, c: 1.1715, m: 0.0779 },
  ],
  female: [
    { from: 17, c: 1.1549, m: 0.0678 },
    { from: 20, c: 1.1599, m: 0.0717 },
    { from: 30, c: 1.1423, m: 0.0632 },
    { from: 40, c: 1.1333, m: 0.0612 },
    { from: 50, c: 1.1339, m: 0.0645 },
  ],
};

/** Densidad corporal (g/ml) o null si la edad está fuera de la tabla (menos de 17 años). */
export function bodyDensityDurninWomersley(sex: Sex, ageYears: number, sumOfFourMm: number): number | null {
  const row = [...DURNIN_WOMERSLEY[sex]].reverse().find((r) => ageYears >= r.from);
  if (!row || sumOfFourMm <= 0) return null;
  return row.c - row.m * Math.log10(sumOfFourMm);
}

/** Porcentaje de grasa a partir de la densidad (Siri, 1961). */
export function bodyFatSiri(density: number): number {
  return 495 / density - 450;
}
