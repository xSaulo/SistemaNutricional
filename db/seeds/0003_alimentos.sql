-- Grupos de intercambio y base inicial de alimentos de la plataforma
-- (organization_id NULL). Se puede correr varias veces: actualiza lo que existe
-- y agrega lo que falta; nunca borra, porque los planes guardados apuntan aquí.
--
-- Intercambios: valores de las listas de la ADA («Choose Your Foods»), que la
-- Escuela de Nutrición de la UCR enseña junto con las listas colombianas (D62).
-- Lácteos y proteínas van separados por su grasa. La ADA da de 0 a 3 g de grasa
-- para la leche descremada (100 kcal): usamos 2 g, que cuadra con las kcal. Para
-- azúcares y dulces da 15 g de carbohidratos y «unas 70 kcal» porque la grasa
-- varía: usamos 60 kcal, sin grasa. Cada organización puede ajustar sus valores.
--
-- Alimentos: valores por 100 g de referencia (USDA FoodData Central, SR Legacy).
-- Los alimentos costarricenses de INCIENSA están en 0004_alimentos_inciensa.sql
-- y la tabla de INCAP se carga con `pnpm db:import:foods` (no va en el repositorio).

INSERT INTO food_groups (organization_id, code, name, exchange_kcal, exchange_protein_g, exchange_carbs_g, exchange_fat_g, sort_order)
VALUES
  (NULL, 'starch',        'Harinas',                  80, 3, 15, 1,  10),
  (NULL, 'vegetable',     'Vegetales',                25, 2,  5, 0,  20),
  (NULL, 'fruit',         'Frutas',                   60, 0, 15, 0,  30),
  (NULL, 'dairy',         'Lácteos descremados',     100, 8, 12, 2,  40),
  (NULL, 'dairy_reduced', 'Lácteos semidescremados', 120, 8, 12, 5,  41),
  (NULL, 'dairy_whole',   'Lácteos enteros',         160, 8, 12, 8,  42),
  (NULL, 'protein_lean',  'Proteínas magras',         45, 7,  0, 2,  49),
  (NULL, 'protein',       'Proteínas semigrasas',     75, 7,  0, 5,  50),
  (NULL, 'protein_high',  'Proteínas grasas',        100, 7,  0, 8,  51),
  (NULL, 'fat',           'Grasas',                   45, 0,  0, 5,  60),
  (NULL, 'sugar',         'Azúcares y dulces',        60, 0, 15, 0,  70)
ON CONFLICT ((coalesce(organization_id, '00000000-0000-0000-0000-000000000000'::uuid)), code) DO UPDATE SET
  name = EXCLUDED.name, exchange_kcal = EXCLUDED.exchange_kcal, exchange_protein_g = EXCLUDED.exchange_protein_g,
  exchange_carbs_g = EXCLUDED.exchange_carbs_g, exchange_fat_g = EXCLUDED.exchange_fat_g, sort_order = EXCLUDED.sort_order;

CREATE TEMP TABLE seed_foods (
  ref text PRIMARY KEY, grp text, name text, kcal numeric, protein numeric, carbs numeric, fat numeric,
  fiber numeric, allergens text[]
) ON COMMIT DROP;

INSERT INTO seed_foods VALUES
  -- Harinas
  ('arroz_blanco_cocido',    'starch',    'Arroz blanco cocido',                130, 2.7, 28.2, 0.3, 0.4, '{}'),
  ('frijoles_negros_cocidos','starch',    'Frijoles negros cocidos',            132, 8.9, 23.7, 0.5, 8.7, '{}'),
  ('garbanzos_cocidos',      'starch',    'Garbanzos cocidos',                  164, 8.9, 27.4, 2.6, 7.6, '{}'),
  ('lentejas_cocidas',       'starch',    'Lentejas cocidas',                   116, 9.0, 20.1, 0.4, 7.9, '{}'),
  ('tortilla_maiz',          'starch',    'Tortilla de maíz',                   218, 5.7, 44.6, 2.9, 6.3, '{}'),
  ('pan_blanco',             'starch',    'Pan blanco',                         265, 9.0, 49.0, 3.2, 2.7, '{gluten}'),
  ('pan_integral',           'starch',    'Pan integral',                       247, 13.0, 41.0, 3.4, 7.0, '{gluten}'),
  ('avena_hojuelas',         'starch',    'Avena en hojuelas (cruda)',          389, 16.9, 66.3, 6.9, 10.6, '{gluten}'),
  ('papa_cocida',            'starch',    'Papa cocida sin cáscara',             87, 1.9, 20.1, 0.1, 1.8, '{}'),
  ('platano_maduro_cocido',  'starch',    'Plátano maduro cocido',              116, 0.8, 31.2, 0.2, 2.3, '{}'),
  ('pasta_cocida',           'starch',    'Pasta cocida',                       158, 5.8, 30.9, 0.9, 1.8, '{gluten}'),
  -- Vegetales
  ('brocoli_cocido',         'vegetable', 'Brócoli cocido',                      35, 2.4, 7.2, 0.4, 3.3, '{}'),
  ('zanahoria_cruda',        'vegetable', 'Zanahoria cruda',                     41, 0.9, 9.6, 0.2, 2.8, '{}'),
  ('tomate',                 'vegetable', 'Tomate',                              18, 0.9, 3.9, 0.2, 1.2, '{}'),
  ('lechuga',                'vegetable', 'Lechuga',                             15, 1.4, 2.9, 0.2, 1.3, '{}'),
  ('pepino',                 'vegetable', 'Pepino',                              15, 0.7, 3.6, 0.1, 0.5, '{}'),
  ('espinaca_cruda',         'vegetable', 'Espinaca cruda',                      23, 2.9, 3.6, 0.4, 2.2, '{}'),
  ('chayote_cocido',         'vegetable', 'Chayote cocido',                      24, 0.6, 5.1, 0.5, 2.8, '{}'),
  -- Frutas
  ('banano',                 'fruit',     'Banano',                              89, 1.1, 22.8, 0.3, 2.6, '{}'),
  ('manzana',                'fruit',     'Manzana',                             52, 0.3, 13.8, 0.2, 2.4, '{}'),
  ('papaya',                 'fruit',     'Papaya',                              43, 0.5, 10.8, 0.3, 1.7, '{}'),
  ('pina',                   'fruit',     'Piña',                                50, 0.5, 13.1, 0.1, 1.4, '{}'),
  ('naranja',                'fruit',     'Naranja',                             47, 0.9, 11.8, 0.1, 2.4, '{}'),
  ('fresa',                  'fruit',     'Fresa',                               32, 0.7, 7.7, 0.3, 2.0, '{}'),
  ('sandia',                 'fruit',     'Sandía',                              30, 0.6, 7.6, 0.2, 0.4, '{}'),
  ('mango',                  'fruit',     'Mango',                               60, 0.8, 15.0, 0.4, 1.6, '{}'),
  -- Lácteos
  ('leche_descremada',       'dairy',     'Leche descremada',                    34, 3.4, 5.0, 0.1, 0, '{milk,lactose}'),
  ('leche_entera',           'dairy_whole',     'Leche entera',                        61, 3.2, 4.8, 3.3, 0, '{milk,lactose}'),
  ('yogur_natural_descremado','dairy',    'Yogur natural descremado',            56, 5.7, 7.7, 0.2, 0, '{milk,lactose}'),
  -- Proteínas
  ('huevo',                  'protein',   'Huevo entero',                       143, 12.6, 0.7, 9.5, 0, '{egg}'),
  ('pechuga_pollo_cocida',   'protein_lean',   'Pechuga de pollo cocida sin piel',   165, 31.0, 0, 3.6, 0, '{}'),
  ('atun_en_agua',           'protein_lean',   'Atún en agua, escurrido',            116, 25.5, 0, 0.8, 0, '{fish}'),
  ('carne_molida_magra',     'protein',   'Carne molida de res magra, cocida',  217, 26.1, 0, 11.7, 0, '{}'),
  ('salmon_cocido',          'protein',   'Salmón cocido',                      206, 22.1, 0, 12.4, 0, '{fish}'),
  ('queso_fresco',           'protein_high',   'Queso fresco',                       299, 18.1, 3.0, 23.8, 0, '{milk,lactose}'),
  -- Grasas
  ('aceite_vegetal',         'fat',       'Aceite vegetal',                     884, 0, 0, 100, 0, '{}'),
  ('aguacate',               'fat',       'Aguacate',                           160, 2.0, 8.5, 14.7, 6.7, '{}'),
  ('mantequilla_mani',       'fat',       'Mantequilla de maní',                588, 25.1, 20.0, 50.4, 6.0, '{peanut}'),
  ('almendras',              'fat',       'Almendras',                          579, 21.2, 21.6, 49.9, 12.5, '{tree_nuts}'),
  -- Azúcares
  ('azucar_blanca',          'sugar',     'Azúcar blanca',                      387, 0, 100, 0, 0, '{}');

UPDATE foods f SET
  food_group_id = g.id, name = s.name, kcal_100g = s.kcal, protein_g_100g = s.protein, carbs_g_100g = s.carbs,
  fat_g_100g = s.fat, fiber_g_100g = s.fiber, allergen_codes = s.allergens
FROM seed_foods s
JOIN food_groups g ON g.organization_id IS NULL AND g.code = s.grp
WHERE f.organization_id IS NULL AND f.source = 'usda_sr' AND f.source_ref = s.ref;

INSERT INTO foods (organization_id, food_group_id, name, source, source_ref, kcal_100g, protein_g_100g, carbs_g_100g, fat_g_100g, fiber_g_100g, allergen_codes)
SELECT NULL, g.id, s.name, 'usda_sr', s.ref, s.kcal, s.protein, s.carbs, s.fat, s.fiber, s.allergens
FROM seed_foods s
JOIN food_groups g ON g.organization_id IS NULL AND g.code = s.grp
WHERE NOT EXISTS (SELECT 1 FROM foods f WHERE f.organization_id IS NULL AND f.source = 'usda_sr' AND f.source_ref = s.ref);

-- Medidas caseras (solo las de equivalencia conocida; el resto se indica en gramos).
CREATE TEMP TABLE seed_portions (ref text, name text, grams numeric, is_default boolean) ON COMMIT DROP;
INSERT INTO seed_portions VALUES
  ('arroz_blanco_cocido', '1 taza', 158, true),
  ('arroz_blanco_cocido', '1/2 taza', 79, false),
  ('frijoles_negros_cocidos', '1/2 taza', 86, true),
  ('garbanzos_cocidos', '1/2 taza', 82, true),
  ('lentejas_cocidas', '1/2 taza', 99, true),
  ('tortilla_maiz', '1 unidad', 26, true),
  ('pan_blanco', '1 rebanada', 25, true),
  ('pan_integral', '1 rebanada', 32, true),
  ('avena_hojuelas', '1/2 taza', 40, true),
  ('pasta_cocida', '1 taza', 140, true),
  ('brocoli_cocido', '1/2 taza', 78, true),
  ('zanahoria_cruda', '1 unidad mediana', 61, true),
  ('tomate', '1 unidad mediana', 123, true),
  ('lechuga', '1 taza picada', 36, true),
  ('espinaca_cruda', '1 taza', 30, true),
  ('banano', '1 unidad mediana', 118, true),
  ('manzana', '1 unidad mediana', 182, true),
  ('papaya', '1 taza en cubos', 145, true),
  ('pina', '1 taza en trozos', 165, true),
  ('naranja', '1 unidad mediana', 131, true),
  ('fresa', '1 taza', 152, true),
  ('sandia', '1 taza en cubos', 152, true),
  ('mango', '1 taza en trozos', 165, true),
  ('leche_descremada', '1 taza', 245, true),
  ('leche_entera', '1 taza', 244, true),
  ('yogur_natural_descremado', '1 taza', 245, true),
  ('huevo', '1 unidad grande', 50, true),
  ('pechuga_pollo_cocida', '1 onza', 28, true),
  ('queso_fresco', '1 onza', 28, true),
  ('aceite_vegetal', '1 cucharadita', 4.5, true),
  ('aguacate', '1/4 de unidad', 50, true),
  ('mantequilla_mani', '1 cucharada', 16, true),
  ('almendras', '1 onza (unas 23 unidades)', 28, true),
  ('azucar_blanca', '1 cucharadita', 4, true);

UPDATE food_portions p SET grams = s.grams, is_default = s.is_default
FROM seed_portions s
JOIN foods f ON f.organization_id IS NULL AND f.source = 'usda_sr' AND f.source_ref = s.ref
WHERE p.food_id = f.id AND p.organization_id IS NULL AND p.name = s.name;

INSERT INTO food_portions (food_id, organization_id, name, grams, is_default)
SELECT f.id, NULL, s.name, s.grams, s.is_default
FROM seed_portions s
JOIN foods f ON f.organization_id IS NULL AND f.source = 'usda_sr' AND f.source_ref = s.ref
WHERE NOT EXISTS (SELECT 1 FROM food_portions p WHERE p.food_id = f.id AND p.organization_id IS NULL AND p.name = s.name);
