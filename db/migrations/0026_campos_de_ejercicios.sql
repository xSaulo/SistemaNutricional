-- =============================================================================
-- Campos de los ejercicios en el editor de rutinas (D162)
--
-- El 29 dic Saul pidió, en el editor de rutinas, una configuración con
-- casillas para mostrar u ocultar los campos de cada ejercicio (series,
-- repeticiones, carga, tempo…), para que cada entrenador lo adapte a su forma
-- de trabajar.
--
-- * routine_exercises suma tres campos comunes que no estaban: esfuerzo
--   (RPE o RIR), tiempo (cardio, planchas) y distancia.
-- * routine_editor_settings guarda, por persona del equipo, qué campos ve en
--   las tarjetas del editor. Sin fila, los de siempre. Ocultar un campo no
--   borra lo que ya tenía: se sigue guardando y el cliente lo sigue viendo.
-- =============================================================================

ALTER TABLE routine_exercises
  ADD COLUMN effort   text,
  ADD COLUMN duration text,
  ADD COLUMN distance text;

COMMENT ON COLUMN routine_exercises.effort IS 'Esfuerzo pedido, como «RPE 8» o «RIR 2» (D162).';
COMMENT ON COLUMN routine_exercises.duration IS 'Tiempo, como «30 s» o «20 min» (D162).';
COMMENT ON COLUMN routine_exercises.distance IS 'Distancia, como «400 m» o «5 km» (D162).';

CREATE TABLE routine_editor_settings (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  membership_id    uuid NOT NULL,
  exercise_fields  text[] NOT NULL,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, membership_id),
  FOREIGN KEY (organization_id, membership_id) REFERENCES memberships(organization_id, id) ON DELETE CASCADE,
  CHECK (exercise_fields <@ ARRAY['sets','reps','restSeconds','blockLabel','load','tempo','effort','duration','distance','notes']::text[])
);
COMMENT ON TABLE routine_editor_settings IS 'Fase 2. Campos de los ejercicios que cada persona del equipo ve en el editor de rutinas (D162).';

SELECT app.enable_tenant_rls('routine_editor_settings'::regclass);
GRANT SELECT, INSERT, UPDATE, DELETE ON routine_editor_settings TO sn_app, sn_system;
