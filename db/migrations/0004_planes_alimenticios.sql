-- =============================================================================
-- Migración 0004 · Planes alimenticios
--
-- Una medida casera que ya se usa en un plan no se puede quitar del alimento
-- (la llave foránea de meal_plan_items lo impide). Para que esa revisión, y la
-- de la API antes de quitarla, no recorran todas las líneas de todos los
-- planes, se indexa la columna. Es parcial porque la mayoría de las líneas se
-- indican en gramos, sin medida casera.
-- =============================================================================

CREATE INDEX meal_plan_items_portion_idx ON meal_plan_items (food_portion_id) WHERE food_portion_id IS NOT NULL;
