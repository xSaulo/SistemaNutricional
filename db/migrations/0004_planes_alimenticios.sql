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

-- La lista de alimentos va por nombre sin tildes (search_text) y se pagina por
-- cursor (search_text, id). La API lee por separado la base de la plataforma y
-- los alimentos propios de la organización, cada uno por su índice parcial ya
-- ordenado: así cada página lee solo las filas que muestra aunque la tabla
-- crezca con los alimentos de todas las organizaciones. El segundo reemplaza a
-- foods_org_idx, que queda cubierto por él.
CREATE INDEX foods_list_platform_idx ON foods (search_text, id) WHERE organization_id IS NULL;
CREATE INDEX foods_list_org_idx ON foods (organization_id, search_text, id) WHERE organization_id IS NOT NULL;
DROP INDEX foods_org_idx;
