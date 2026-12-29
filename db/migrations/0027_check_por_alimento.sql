-- =============================================================================
-- Check por alimento en el checklist del portal (D163)
--
-- item_type 'food': el cliente marcó un alimento de una opción de su plan.
-- ref_id = meal_plan_items.id y meal_option_id = la opción a la que pertenece.
-- La comida cuenta como cumplida solo con su propia fila 'meal' (la API la
-- crea al marcar todos los alimentos de la opción), así que la adherencia
-- no cambia.
-- =============================================================================

ALTER TABLE checklist_entries DROP CONSTRAINT checklist_entries_item_type_check;
ALTER TABLE checklist_entries ADD CONSTRAINT checklist_entries_item_type_check
  CHECK (item_type IN ('meal','supplement','water','workout','food'));
