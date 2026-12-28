-- =============================================================================
-- Suplementos en un solo lugar (D155)
--
-- El 28 dic Saul pidió dejar solo «Medicamentos y suplementos»: el plan
-- alimenticio tenía su propia lista de suplementos y quedaba repetida. Desde
-- ahora lo que el cliente toma vive en client_medications, y lo que va en su
-- checklist (y sus recordatorios) son los medicamentos y suplementos con días
-- (days_of_week). NULL = no va en el checklist, solo queda anotado.
--
-- Los suplementos de los planes de cada cliente pasan aquí, uno por nombre:
-- vigente si está en el plan vigente o en un borrador, y terminado (con su
-- fecha) si solo estaba en versiones viejas. Las marcas del checklist y los
-- recordatorios que apuntaban al suplemento del plan pasan al nuevo. Las filas
-- de meal_plan_supplements se conservan; las plantillas las siguen usando.
-- =============================================================================

ALTER TABLE client_medications
  ADD COLUMN timing_note    text,
  ADD COLUMN scheduled_time time,
  ADD COLUMN days_of_week   smallint CHECK (days_of_week BETWEEN 1 AND 127);

CREATE INDEX client_medications_checklist_idx ON client_medications (organization_id, client_id) WHERE days_of_week IS NOT NULL;

COMMENT ON TABLE client_medications IS 'Fase 1. Medicamentos y suplementos del cliente. Con days_of_week van en su checklist diario y sus recordatorios (D155).';
COMMENT ON COLUMN client_medications.days_of_week IS 'Días en que va en el checklist (bits de lunes a domingo). NULL = solo anotado.';
COMMENT ON TABLE meal_plan_supplements IS 'Fase 1. Suplementos de las plantillas. En los planes de un cliente ya no se usan: van en client_medications (D155).';

CREATE TEMP TABLE plan_supp AS
SELECT s.organization_id, s.id AS supplement_id, p.client_id, lower(btrim(s.name)) AS key,
       btrim(s.name) AS name, s.dose, s.timing_note, s.scheduled_time, s.days_of_week,
       p.status, p.version, p.valid_from, p.valid_to, p.archived_at
  FROM meal_plan_supplements s
  JOIN meal_plans p ON p.organization_id = s.organization_id AND p.id = s.meal_plan_id
 WHERE NOT p.is_template AND btrim(s.name) <> '';

-- La versión que manda de cada suplemento: la vigente, si no el borrador, si no la más nueva.
CREATE TEMP TABLE supp_pick AS
SELECT DISTINCT ON (organization_id, client_id, key) *
  FROM plan_supp
 ORDER BY organization_id, client_id, key, (status = 'active') DESC, (status = 'draft') DESC, version DESC;

CREATE TEMP TABLE supp_target AS
SELECT p.*,
       m.id IS NOT NULL AS existed,
       coalesce(m.id, app.uuid_v7()) AS medication_id,
       (SELECT min(x.valid_from) FROM plan_supp x
         WHERE x.organization_id = p.organization_id AND x.client_id = p.client_id AND x.key = p.key AND x.status <> 'draft') AS first_from
  FROM supp_pick p
  LEFT JOIN LATERAL (
    SELECT m.id FROM client_medications m
     WHERE m.organization_id = p.organization_id AND m.client_id = p.client_id
       AND lower(btrim(m.name)) = p.key AND m.is_active
     ORDER BY m.created_at
     LIMIT 1
  ) m ON true;

-- Si ya estaba anotado, solo se le pone cuándo y qué días.
UPDATE client_medications m
   SET timing_note = coalesce(m.timing_note, t.timing_note),
       scheduled_time = coalesce(m.scheduled_time, t.scheduled_time),
       days_of_week = coalesce(m.days_of_week, t.days_of_week),
       updated_at = now()
  FROM supp_target t
 WHERE t.existed AND m.organization_id = t.organization_id AND m.id = t.medication_id;

INSERT INTO client_medications
  (organization_id, id, client_id, kind, name, dose, timing_note, scheduled_time, days_of_week, started_on, ended_on, is_active, notes)
SELECT organization_id, medication_id, client_id, 'supplement', name, dose, timing_note, scheduled_time, days_of_week,
       coalesce(first_from, current_date),
       CASE WHEN status IN ('active', 'draft') THEN NULL ELSE coalesce(valid_to, archived_at::date, current_date) END,
       status IN ('active', 'draft'),
       'Venía del plan alimenticio.'
  FROM supp_target
 WHERE NOT existed;

-- Marcas del checklist: si el mismo día quedan dos del mismo suplemento (el plan
-- cambió a media jornada), se queda la más reciente.
DELETE FROM checklist_entries e
 USING (
   SELECT e2.organization_id, e2.entry_date, e2.id,
          row_number() OVER (PARTITION BY e2.organization_id, e2.client_id, e2.entry_date, t.medication_id ORDER BY e2.recorded_at DESC) AS rn
     FROM checklist_entries e2
     JOIN plan_supp s ON s.organization_id = e2.organization_id AND s.supplement_id = e2.ref_id
     JOIN supp_target t ON t.organization_id = s.organization_id AND t.client_id = s.client_id AND t.key = s.key
    WHERE e2.item_type = 'supplement'
 ) d
 WHERE d.rn > 1 AND e.organization_id = d.organization_id AND e.entry_date = d.entry_date AND e.id = d.id;

UPDATE checklist_entries e
   SET ref_id = t.medication_id
  FROM plan_supp s
  JOIN supp_target t ON t.organization_id = s.organization_id AND t.client_id = s.client_id AND t.key = s.key
 WHERE e.item_type = 'supplement' AND e.organization_id = s.organization_id AND e.ref_id = s.supplement_id;

UPDATE reminder_rules r
   SET ref_id = t.medication_id, updated_at = now()
  FROM plan_supp s
  JOIN supp_target t ON t.organization_id = s.organization_id AND t.client_id = s.client_id AND t.key = s.key
 WHERE r.item_type = 'supplement' AND r.organization_id = s.organization_id AND r.ref_id = s.supplement_id;

DROP TABLE supp_target;
DROP TABLE supp_pick;
DROP TABLE plan_supp;
