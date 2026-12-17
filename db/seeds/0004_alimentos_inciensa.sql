-- Alimentos costarricenses de la tabla de INCIENSA (D62):
-- «Tabla de composición de los alimentos de Costa Rica: macronutrientes y fibra
-- dietética», INCIENSA, 2006. Valores por 100 g de porción comestible, tal como
-- están impresos. Los carbohidratos son los totales (incluyen la fibra), igual
-- que en los alimentos de USDA; la energía es la de la tabla.
--
-- Se dejaron fuera las filas sin energía analizada (solo fibra), la cáscara de
-- plátano y el yumplón, cuyos carbohidratos no cuadran en la tabla impresa.
-- El grupo de intercambio es una clasificación inicial; los bocadillos
-- industriales quedan sin grupo porque mezclan harina y grasa.
--
-- Se puede correr varias veces: actualiza por código de la tabla y nunca borra.

CREATE TEMP TABLE seed_inciensa (
  ref text PRIMARY KEY, grp text, name text, kcal numeric, protein numeric, carbs numeric, fat numeric,
  fiber numeric, allergens text[]
) ON COMMIT DROP;

INSERT INTO seed_inciensa VALUES
  ('A-1', 'starch', 'Arroz integral hervido', 196, 8.3, 38.2, 1.1, 3.2, '{}'),
  ('A-2', 'starch', 'Arroz precocido hervido', 171, 3.4, 38.7, 0.3, 2.5, '{}'),
  ('A-3', 'starch', 'Arroz pulido (blanco) hervido', 175, 4.2, 38.8, 0.3, 2.8, '{}'),
  ('A-4', 'starch', 'Galleta dulce de harina refinada, industrial', 446, 6.5, 78.4, 11.8, 2.7, '{gluten}'),
  ('A-5', 'starch', 'Galleta dulce de harina refinada, de panadería', 400, 9.7, 79.5, 4.8, 3.0, '{gluten}'),
  ('A-6', 'starch', 'Galleta integral salada, industrial', 420, 10.1, 72.0, 10.2, 10.2, '{gluten}'),
  ('A-7', 'starch', 'Galleta integral dulce, industrial', 460, 7.3, 72.1, 15.8, 5.0, '{gluten}'),
  ('A-8', 'starch', 'Galleta salada tipo «cocktail», industrial', 503, 5.3, 66.1, 24.2, 1.8, '{gluten}'),
  ('A-9', 'starch', 'Galleta tipo saladina, harina refinada', 427, 10.4, 69.8, 11.8, 4.2, '{gluten}'),
  ('A-10', 'starch', 'Galleta de soda salada, industrial', 385, 9.7, 83.8, 1.2, 4.1, '{gluten}'),
  ('A-11', 'starch', 'Harina de maíz blanco precocida con cal, cruda', 387, 9.7, 78.4, 3.8, 10.0, '{}'),
  ('A-12', 'starch', 'Harina de trigo refinada, cruda', 362, 12.0, 76.6, 0.9, 3.3, '{gluten}'),
  ('A-13', 'starch', 'Masa de maíz blanco con cal, artesanal', 135, 3.4, 28.8, 0.7, 3.4, '{}'),
  ('A-17', 'starch', 'Pan blanco industrial en tajadas', 296, 9.6, 58.5, 2.6, 3.6, '{gluten}'),
  ('A-18', 'starch', 'Pan dulce industrial', 322, 10.8, 52.8, 7.5, 2.8, '{gluten}'),
  ('A-19', 'starch', 'Pan francés de panadería', 336, 11.6, 67.6, 2.1, 4.7, '{gluten}'),
  ('A-20', 'starch', 'Pan integral de molde, industrial (marca 1)', 276, 9.8, 54.6, 2.0, 6.4, '{gluten}'),
  ('A-21', 'starch', 'Pan integral de molde, industrial (marca 2)', 276, 10.0, 56.5, 1.1, 7.4, '{gluten}'),
  ('A-22', 'starch', 'Pan integral de molde, industrial (marca 3)', 306, 11.2, 57.3, 3.6, 6.0, '{gluten}'),
  ('A-23', 'starch', 'Pan integral rico en fibra, de molde (marca 1)', 271, 9.1, 56.3, 1.0, 9.6, '{gluten}'),
  ('A-24', 'starch', 'Pan integral rico en fibra, de molde (marca 2)', 258, 12.1, 50.5, 0.8, 10.9, '{gluten}'),
  ('A-25', 'starch', 'Pan integral rico en fibra, de molde (marca 3)', 312, 11.6, 53.8, 5.6, 6.1, '{gluten}'),
  ('A-26', 'starch', 'Pan bajo en sodio, harina refinada (de hospital)', 367, 0.7, 60.1, 13.7, 5.3, '{gluten}'),
  ('A-27', 'starch', 'Pasta de sémola, hervida', 130, 4.9, 27.3, 0.1, NULL, '{gluten}'),
  ('A-28', 'starch', 'Pasta sin huevo tipo espagueti, cocida', 103, 3.1, 22.5, 0.1, 1.6, '{gluten}'),
  ('A-29', 'starch', 'Pasta con huevo de sémola, hervida', 130, 5.2, 26.9, 0.2, NULL, '{gluten,egg}'),
  ('A-30', 'starch', 'Pasta popular de harina de trigo, hervida', 129, 4.7, 27.4, 0.1, NULL, '{gluten}'),
  ('A-31', 'starch', 'Pasta precocida de sémola, hervida', 130, 4.5, 27.7, 0.1, NULL, '{gluten}'),
  ('A-32', 'starch', 'Pasta precocida con huevo, hervida', 130, 4.8, 27.4, 0.1, NULL, '{gluten,egg}'),
  ('A-33', 'starch', 'Pasta con soya, hervida', 130, 4.6, 27.5, 0.2, NULL, '{gluten,soy}'),
  ('A-34', 'starch', 'Tortilla de maíz blanco con cal, artesanal', 201, 4.8, 43.8, 0.7, 6.4, '{}'),
  ('A-35', 'starch', 'Tortilla de maíz blanco con cal, industrial', 221, 5.1, 47.8, 1.0, 7.0, '{}'),
  ('B-1', 'vegetable', 'Caiba cruda', 16, 0.7, 3.2, 0.1, 2.4, '{}'),
  ('B-3', 'vegetable', 'Chicasquil, hojas crudas', 99, 6.8, 14.1, 1.7, 10.5, '{}'),
  ('B-4', 'vegetable', 'Culantro coyote, hojas crudas', 42, 1.8, 7.9, 0.4, 6.9, '{}'),
  ('B-5', 'vegetable', 'Flor de poró cruda', 28, 1.6, 5.2, 0.1, 3.9, '{}'),
  ('B-6', 'starch', 'Guineo cuadrado verde, pulpa cruda', 157, 1.3, 37.6, 0.2, 6.5, '{}'),
  ('B-7', 'starch', 'Guineo negro verde, pulpa cruda', 103, 1.5, 24, 0.1, 4.2, '{}'),
  ('B-8', 'starch', 'Malanga con cáscara, cocida', 106, 1.8, 24.5, 0.1, NULL, '{}'),
  ('B-9', 'starch', 'Malanga sin cáscara, cocida', 111, 1.5, 25.6, 0.1, NULL, '{}'),
  ('B-10', 'starch', 'Ñame pelado, cocido', 90, 2.3, 19.9, 0.1, 2.2, '{}'),
  ('B-11', 'vegetable', 'Chira de plátano cruda', 45, 1.4, 7.9, 0.9, 6.2, '{}'),
  ('B-13', 'starch', 'Plátano verde, pulpa cruda', 160, 0.9, 38.6, 0.2, 6.2, '{}'),
  ('B-14', 'vegetable', 'Tacaco crudo', 73, 1.8, 15.9, 0.2, 2.5, '{}'),
  ('B-15', 'starch', 'Tiquisque pelado, cocido', 99, 1.3, 23.2, 0.1, 2.5, '{}'),
  ('B-16a', 'starch', 'Yuca pelada, cocida (La Fortuna)', 112, 0.4, 27.3, 0.1, 2.0, '{}'),
  ('B-16b', 'starch', 'Yuca pelada, cocida (Pital)', 117, 0.5, 28.4, 0.1, 2.0, '{}'),
  ('C-1', 'fruit', 'Cas con cáscara, crudo', 74, 1.2, 15.4, 0.8, 10.1, '{}'),
  ('C-6', 'fruit', 'Limón mandarina, jugo', 24, 0.3, 5.8, 0.0, 0.3, '{}'),
  ('C-7', 'fruit', 'Mamón chino maduro', 76, 0.8, 17.4, 0.3, 5.8, '{}'),
  ('C-10', 'fruit', 'Mora cruda', 74, 1.3, 13.7, 1.6, 8.8, '{}'),
  ('C-12', 'starch', 'Pejibaye crudo, variedad Guápiles', 230, 2.8, 37.5, 7.7, NULL, '{}'),
  ('C-13', 'starch', 'Pejibaye crudo, variedad Yurimaguas', 144, 1.5, 31.7, 1.3, NULL, '{}'),
  ('C-14', 'starch', 'Pejibaye crudo, variedad Guatuso', 212, 1.7, 38.9, 5.5, NULL, '{}'),
  ('C-15', 'starch', 'Pejibaye crudo, variedad Tucurrique', 214, 2.1, 38.1, 5.9, NULL, '{}'),
  ('C-16', 'starch', 'Pejibaye cocido, variedad Guápiles', 191, 2.3, 33.5, 5.3, NULL, '{}'),
  ('C-17', 'starch', 'Pejibaye cocido, variedad Yurimaguas', 138, 1.4, 31.2, 0.9, NULL, '{}'),
  ('C-18', 'starch', 'Pejibaye cocido, variedad Guatuso', 185, 1.3, 36.3, 3.8, NULL, '{}'),
  ('C-19', 'starch', 'Pejibaye cocido, variedad Tucurrique', 179, 1.7, 35, 3.6, NULL, '{}'),
  ('E-1', 'protein_lean', 'Cambute, carne cruda (Bahía Ballena)', 104, 23.8, 1.6, 0.3, NULL, '{mollusks}'),
  ('E-2', 'protein_lean', 'Cambute, carne cruda (Golfito)', 102, 23.4, 1.7, 0.2, NULL, '{mollusks}'),
  ('E-3', 'protein_lean', 'Cambute, carne cruda (Playa Lagarto)', 104, 23.7, 1.5, 0.3, NULL, '{mollusks}'),
  ('R-1', NULL, 'Chicharrón de piel de cerdo extruido, industrial', 479, 54.6, 9.0, 25.0, 2.8, '{}'),
  ('R-2', NULL, 'Snack extruido de maíz con queso, industrial', 543, 8.7, 52.4, 33.2, 4.5, '{milk}'),
  ('R-3', NULL, 'Snack extruido de trigo con queso, industrial', 453, 10.6, 61.8, 18.2, 2.8, '{gluten,milk}'),
  ('R-4', NULL, 'Snack extruido de maíz, industrial', 532, 9.7, 56.0, 29.9, 6.9, '{}'),
  ('R-5', 'fat', 'Maní tostado salado, industrial', 640, 27.5, 16.2, 51.7, 15.5, '{peanut}'),
  ('R-6', NULL, 'Papas fritas en hojuelas, industrial', 537, 8.2, 53.4, 32.3, 4.3, '{}'),
  ('R-7', NULL, 'Snack extruido de polenta y maíz con queso, industrial', 486, 9.9, 62.2, 21.9, 1.5, '{milk}'),
  ('R-9', NULL, 'Yuca frita en hojuelas, industrial', 511, 3.7, 63.2, 27.0, 3.9, '{}');

UPDATE foods f SET
  food_group_id = g.id, name = s.name, kcal_100g = s.kcal, protein_g_100g = s.protein, carbs_g_100g = s.carbs,
  fat_g_100g = s.fat, fiber_g_100g = s.fiber, allergen_codes = s.allergens, updated_at = now()
FROM seed_inciensa s
LEFT JOIN food_groups g ON g.organization_id IS NULL AND g.code = s.grp
WHERE f.organization_id IS NULL AND f.source = 'inciensa_2006' AND f.source_ref = s.ref;

INSERT INTO foods (organization_id, food_group_id, name, source, source_ref, kcal_100g, protein_g_100g, carbs_g_100g, fat_g_100g, fiber_g_100g, allergen_codes)
SELECT NULL, g.id, s.name, 'inciensa_2006', s.ref, s.kcal, s.protein, s.carbs, s.fat, s.fiber, s.allergens
FROM seed_inciensa s
LEFT JOIN food_groups g ON g.organization_id IS NULL AND g.code = s.grp
WHERE NOT EXISTS (SELECT 1 FROM foods f WHERE f.organization_id IS NULL AND f.source = 'inciensa_2006' AND f.source_ref = s.ref);
