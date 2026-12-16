-- =============================================================================
-- Migración 0005 · Checklist diario y adherencia
--
-- 1. checklist_entries está particionada por mes y las particiones se crean
--    por adelantado (app.ensure_monthly_partitions). Una partición por defecto
--    recibe cualquier fecha que no tenga la suya (por ejemplo, un día del mes
--    anterior a la instalación), para que marcar nunca falle por eso. La API
--    sigue creando los meses que vienen al arrancar y dos veces al día.
-- 2. daily_adherence guarda con qué fórmula se calculó la nota del día, como
--    el resto de los valores calculados.
-- =============================================================================

CREATE TABLE IF NOT EXISTS checklist_entries_default PARTITION OF checklist_entries DEFAULT;

ALTER TABLE daily_adherence ADD COLUMN score_formula text;
COMMENT ON COLUMN daily_adherence.score_formula IS 'Versión de la fórmula de adherencia con que se calculó score_pct (por ejemplo adherence-v1).';
