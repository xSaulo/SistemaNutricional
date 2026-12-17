-- Catálogo estándar de mediciones (organization_id NULL = de la plataforma).
-- Se puede correr varias veces: actualiza lo que existe y agrega lo que falta.
-- Los códigos de las calculadas coinciden con packages/shared/src/formulas.

INSERT INTO metric_definitions (organization_id, code, name, category, unit, decimals, min_value, max_value, is_calculated, formula_code, display_order)
VALUES
  -- Peso y talla
  (NULL, 'weight', 'Peso', 'anthropometry', 'kg', 1, 1, 500, false, NULL, 10),
  (NULL, 'height', 'Talla', 'anthropometry', 'cm', 1, 30, 250, false, NULL, 20),
  -- Circunferencias
  (NULL, 'waist', 'Cintura', 'circumference', 'cm', 1, 20, 300, false, NULL, 100),
  (NULL, 'hip', 'Cadera', 'circumference', 'cm', 1, 20, 300, false, NULL, 110),
  (NULL, 'abdomen', 'Abdomen', 'circumference', 'cm', 1, 20, 300, false, NULL, 115),
  (NULL, 'neck', 'Cuello', 'circumference', 'cm', 1, 10, 100, false, NULL, 120),
  (NULL, 'chest', 'Pecho', 'circumference', 'cm', 1, 30, 250, false, NULL, 130),
  (NULL, 'arm_relaxed', 'Brazo relajado', 'circumference', 'cm', 1, 5, 100, false, NULL, 140),
  (NULL, 'arm_flexed', 'Brazo contraído', 'circumference', 'cm', 1, 5, 100, false, NULL, 150),
  (NULL, 'thigh', 'Muslo', 'circumference', 'cm', 1, 10, 150, false, NULL, 160),
  (NULL, 'calf', 'Pantorrilla', 'circumference', 'cm', 1, 10, 100, false, NULL, 170),
  -- Pliegues
  (NULL, 'triceps_skinfold', 'Pliegue tricipital', 'skinfold', 'mm', 1, 1, 80, false, NULL, 200),
  (NULL, 'biceps_skinfold', 'Pliegue bicipital', 'skinfold', 'mm', 1, 1, 80, false, NULL, 210),
  (NULL, 'subscapular_skinfold', 'Pliegue subescapular', 'skinfold', 'mm', 1, 1, 80, false, NULL, 220),
  (NULL, 'suprailiac_skinfold', 'Pliegue suprailíaco', 'skinfold', 'mm', 1, 1, 80, false, NULL, 230),
  (NULL, 'abdominal_skinfold', 'Pliegue abdominal', 'skinfold', 'mm', 1, 1, 80, false, NULL, 240),
  (NULL, 'thigh_skinfold', 'Pliegue del muslo', 'skinfold', 'mm', 1, 1, 80, false, NULL, 250),
  (NULL, 'calf_skinfold', 'Pliegue de la pantorrilla', 'skinfold', 'mm', 1, 1, 80, false, NULL, 260),
  -- Composición corporal medida con equipo (bioimpedancia)
  (NULL, 'body_fat_pct', 'Grasa corporal (equipo)', 'body_composition', '%', 1, 1, 75, false, NULL, 300),
  (NULL, 'muscle_mass_kg', 'Masa muscular (equipo)', 'body_composition', 'kg', 1, 1, 200, false, NULL, 310),
  (NULL, 'body_water_pct', 'Agua corporal (equipo)', 'body_composition', '%', 1, 10, 90, false, NULL, 320),
  (NULL, 'visceral_fat_level', 'Grasa visceral (nivel)', 'body_composition', 'nivel', 0, 1, 60, false, NULL, 330),
  (NULL, 'total_body_water_l', 'Agua corporal total (equipo)', 'body_composition', 'L', 1, 5, 150, false, NULL, 325),
  (NULL, 'inbody_score', 'Puntaje InBody', 'body_composition', 'pts', 0, 0, 120, false, NULL, 335),
  (NULL, 'bmr_device', 'Metabolismo basal (equipo)', 'energy', 'kcal', 0, 500, 5000, false, NULL, 505),
  -- Signos vitales
  (NULL, 'resting_heart_rate', 'Frecuencia cardíaca en reposo', 'vital', 'lpm', 0, 20, 250, false, NULL, 400),
  (NULL, 'systolic_bp', 'Presión sistólica', 'vital', 'mmHg', 0, 50, 260, false, NULL, 410),
  (NULL, 'diastolic_bp', 'Presión diastólica', 'vital', 'mmHg', 0, 30, 160, false, NULL, 420),
  -- Calculadas por la API
  (NULL, 'bmi', 'IMC', 'anthropometry', 'kg/m²', 1, NULL, NULL, true, 'bmi', 30),
  (NULL, 'waist_hip_ratio', 'Índice cintura-cadera', 'circumference', '', 2, NULL, NULL, true, 'waist_hip_ratio', 180),
  (NULL, 'waist_height_ratio', 'Índice cintura-talla', 'circumference', '', 2, NULL, NULL, true, 'waist_height_ratio', 190),
  (NULL, 'body_density', 'Densidad corporal', 'body_composition', 'g/ml', 4, NULL, NULL, true, 'durnin_womersley', 340),
  (NULL, 'body_fat_pct_skinfolds', 'Grasa corporal (pliegues)', 'body_composition', '%', 1, NULL, NULL, true, 'durnin_womersley+siri', 350),
  (NULL, 'fat_mass_kg', 'Masa grasa', 'body_composition', 'kg', 1, NULL, NULL, true, 'fat_mass', 360),
  (NULL, 'lean_mass_kg', 'Masa libre de grasa', 'body_composition', 'kg', 1, NULL, NULL, true, 'lean_mass', 370),
  (NULL, 'bmr', 'Gasto energético basal', 'energy', 'kcal', 0, NULL, NULL, true, 'bmr', 500),
  (NULL, 'tdee', 'Gasto energético total', 'energy', 'kcal', 0, NULL, NULL, true, 'tdee', 510)
ON CONFLICT ((coalesce(organization_id, '00000000-0000-0000-0000-000000000000'::uuid)), code) DO UPDATE SET
  name = EXCLUDED.name, category = EXCLUDED.category, unit = EXCLUDED.unit, decimals = EXCLUDED.decimals,
  min_value = EXCLUDED.min_value, max_value = EXCLUDED.max_value, is_calculated = EXCLUDED.is_calculated,
  formula_code = EXCLUDED.formula_code, display_order = EXCLUDED.display_order;
