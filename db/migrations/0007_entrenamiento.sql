-- =============================================================================
-- Migración 0007 · Fase 2, entrega 1: entrenamiento
--
-- Biblioteca de ejercicios (de la plataforma y propios), sus imágenes y videos,
-- rutinas asignadas al cliente con versiones y plantillas, y el registro de las
-- sesiones que el cliente hace. Sale de la sección 8 de db/schema.sql con tres
-- cambios (decisiones D63 a D69 de docs/arquitectura.md):
--
-- 1. routine_sessions.days_of_week es una máscara de días (lunes = bit 1),
--    como las comidas del plan, en lugar de un solo día. 0 = sesión libre: el
--    cliente la hace el día que quiera y no cuenta como planificada.
-- 2. training_routines.version numera las rutinas de cada cliente, como los
--    planes alimenticios.
-- 3. exercise_muscle_groups lleva organization_id para tener RLS de catálogo.
--
-- Además, el portal del cliente puede leer las imágenes de los ejercicios
-- (archivos sin cliente con purpose = 'exercise_media'), y los roles base de
-- las organizaciones que ya existen reciben los permisos nuevos.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Catálogo de grupos musculares (global)
-- -----------------------------------------------------------------------------
CREATE TABLE muscle_groups (
  id           uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  code         text NOT NULL UNIQUE,              -- 'chest','back','quadriceps'...
  name         text NOT NULL,
  body_region  text CHECK (body_region IN ('upper','lower','core','full_body')),
  sort_order   smallint NOT NULL DEFAULT 0
);
COMMENT ON TABLE muscle_groups IS 'Fase 2. Catálogo global de grupos musculares.';

-- -----------------------------------------------------------------------------
-- Ejercicios: organization_id NULL = biblioteca de la plataforma
-- -----------------------------------------------------------------------------
CREATE TABLE exercises (
  id                       uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  organization_id          uuid REFERENCES organizations(id),
  code                     text,                  -- solo la plataforma: llave estable de la semilla
  name                     text NOT NULL,
  search_text              text GENERATED ALWAYS AS (app.normalize_text(name)) STORED,
  primary_muscle_group_id  uuid REFERENCES muscle_groups(id),
  equipment                text,
  difficulty               text CHECK (difficulty IN ('beginner','intermediate','advanced')),
  instructions             text,
  video_url                text,                  -- sin uso: los videos van en exercise_media (D63)
  is_active                boolean NOT NULL DEFAULT true,
  created_by               uuid,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  CHECK (code IS NULL OR organization_id IS NULL)
);
COMMENT ON TABLE exercises IS 'Fase 2. Biblioteca de ejercicios con instrucciones. Los de la plataforma no se editan; cada organización agrega los suyos.';
CREATE UNIQUE INDEX exercises_platform_code_uq ON exercises (code) WHERE organization_id IS NULL;
CREATE INDEX exercises_search_idx ON exercises USING gin (search_text gin_trgm_ops);
-- La lista va por nombre sin tildes y se pagina por cursor; la plataforma y lo
-- propio se leen por separado, cada uno por su índice ya ordenado (como foods, D55).
CREATE INDEX exercises_list_platform_idx ON exercises (search_text, id) WHERE organization_id IS NULL;
CREATE INDEX exercises_list_org_idx ON exercises (organization_id, search_text, id) WHERE organization_id IS NOT NULL;

CREATE TABLE exercise_muscle_groups (
  exercise_id      uuid NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
  muscle_group_id  uuid NOT NULL REFERENCES muscle_groups(id),
  organization_id  uuid REFERENCES organizations(id),   -- el del ejercicio (NULL en la plataforma)
  is_primary       boolean NOT NULL DEFAULT false,
  PRIMARY KEY (exercise_id, muscle_group_id)
);
COMMENT ON TABLE exercise_muscle_groups IS 'Fase 2. Músculos que trabaja cada ejercicio, además del principal.';
CREATE INDEX exercise_muscle_groups_mg_idx ON exercise_muscle_groups (muscle_group_id);

-- Imágenes y videos. Una organización puede agregar los suyos a cualquier
-- ejercicio que ve, también a los de la plataforma; las demás no los ven.
CREATE TABLE exercise_media (
  id               uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  exercise_id      uuid NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
  organization_id  uuid REFERENCES organizations(id),
  kind             text NOT NULL CHECK (kind IN ('image','video','link')),
  file_id          uuid,                          -- imagen subida
  url              text,                          -- video de YouTube (normalizado)
  caption          text,
  sort_order       smallint NOT NULL DEFAULT 0,
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, file_id) REFERENCES files(organization_id, id),
  CHECK (file_id IS NOT NULL OR url IS NOT NULL)
);
COMMENT ON TABLE exercise_media IS 'Fase 2. Imágenes (archivo) y videos de YouTube de cada ejercicio, por organización.';
CREATE INDEX exercise_media_exercise_idx ON exercise_media (exercise_id, organization_id, sort_order);

-- -----------------------------------------------------------------------------
-- Rutinas: plantilla (sin cliente) o asignada al cliente
-- -----------------------------------------------------------------------------
CREATE TABLE training_routines (
  organization_id      uuid NOT NULL,
  id                   uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id            uuid,                       -- NULL = plantilla
  is_template          boolean NOT NULL DEFAULT false,
  name                 text NOT NULL,
  goal                 text,
  status               text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  version              integer NOT NULL DEFAULT 1,
  valid_from           date,
  valid_to             date,
  notes                text,
  based_on_routine_id  uuid,
  created_by           uuid,
  published_at         timestamptz,
  archived_at          timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  CHECK (is_template = (client_id IS NULL)),
  CHECK (NOT is_template OR status <> 'active'),
  CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from)
);
COMMENT ON TABLE training_routines IS 'Fase 2. Rutina asignada o plantilla. Publicada no se edita: se crea una versión nueva. El cliente solo ve la vigente.';
CREATE UNIQUE INDEX training_routines_one_active_uq ON training_routines (organization_id, client_id) WHERE status = 'active';
CREATE INDEX training_routines_client_idx ON training_routines (organization_id, client_id, created_at DESC) WHERE client_id IS NOT NULL;
CREATE INDEX training_routines_templates_idx ON training_routines (organization_id, name) WHERE is_template;

CREATE TABLE routine_sessions (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  routine_id       uuid NOT NULL,
  name             text NOT NULL,                 -- "Día A · Pierna"
  days_of_week     smallint NOT NULL DEFAULT 0 CHECK (days_of_week BETWEEN 0 AND 127),  -- 0 = libre
  scheduled_time   time,
  focus            text,
  sort_order       smallint NOT NULL DEFAULT 0,
  notes            text,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, routine_id) REFERENCES training_routines(organization_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE routine_sessions IS 'Fase 2. Días o sesiones de la rutina; days_of_week es una máscara (lunes = bit 1), 0 = sesión libre.';
CREATE INDEX routine_sessions_routine_idx ON routine_sessions (organization_id, routine_id, sort_order);

CREATE TABLE routine_exercises (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  session_id       uuid NOT NULL,
  exercise_id      uuid NOT NULL REFERENCES exercises(id),
  sort_order       smallint NOT NULL DEFAULT 0,
  block_label      text,                          -- 'A1','A2' para superseries
  sets             smallint,
  reps             text,                          -- '8-12', '30 s'
  load             text,                          -- '20 kg', 'RPE 8'
  rest_seconds     smallint,
  tempo            text,
  notes            text,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, session_id) REFERENCES routine_sessions(organization_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE routine_exercises IS 'Fase 2. Ejercicios de cada sesión con series, repeticiones y descanso.';
CREATE INDEX routine_exercises_session_idx ON routine_exercises (organization_id, session_id, sort_order);
CREATE INDEX routine_exercises_exercise_idx ON routine_exercises (exercise_id);

-- -----------------------------------------------------------------------------
-- Registro de lo hecho
-- -----------------------------------------------------------------------------
CREATE TABLE workout_logs (
  organization_id   uuid NOT NULL,
  id                uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id         uuid NOT NULL,
  routine_id        uuid NOT NULL,
  session_id        uuid NOT NULL,
  performed_on      date NOT NULL,
  status            text NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','partial','skipped')),
  perceived_effort  smallint CHECK (perceived_effort BETWEEN 1 AND 10),
  rating            smallint CHECK (rating BETWEEN 1 AND 5),   -- cómo le fue
  comment           text,
  duration_min      smallint CHECK (duration_min BETWEEN 1 AND 600),
  completed_at      timestamptz,
  recorded_by       uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, client_id, session_id, performed_on),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, routine_id) REFERENCES training_routines(organization_id, id),
  FOREIGN KEY (organization_id, session_id) REFERENCES routine_sessions(organization_id, id)
);
COMMENT ON TABLE workout_logs IS 'Fase 2. Sesión de entrenamiento hecha por el cliente, con su esfuerzo, evaluación y comentario.';
CREATE INDEX workout_logs_client_idx ON workout_logs (organization_id, client_id, performed_on DESC);

CREATE TABLE workout_log_exercises (
  organization_id      uuid NOT NULL,
  workout_log_id       uuid NOT NULL,
  routine_exercise_id  uuid NOT NULL,
  completed            boolean NOT NULL DEFAULT true,
  sets_done            jsonb NOT NULL DEFAULT '[]',   -- [{"reps":10,"loadKg":40}]
  note                 text,
  PRIMARY KEY (organization_id, workout_log_id, routine_exercise_id),
  FOREIGN KEY (organization_id, workout_log_id) REFERENCES workout_logs(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, routine_exercise_id) REFERENCES routine_exercises(organization_id, id)
);
COMMENT ON TABLE workout_log_exercises IS 'Fase 2. Checklist de ejercicios de una sesión hecha, con las series que hizo.';

-- -----------------------------------------------------------------------------
-- updated_at, bitácora y RLS
-- -----------------------------------------------------------------------------
CREATE TRIGGER exercises_touch BEFORE UPDATE ON exercises FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
CREATE TRIGGER training_routines_touch BEFORE UPDATE ON training_routines FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
CREATE TRIGGER workout_logs_touch BEFORE UPDATE ON workout_logs FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
CREATE TRIGGER training_routines_audit AFTER INSERT OR UPDATE OR DELETE ON training_routines
  FOR EACH ROW EXECUTE FUNCTION app.audit_row_change();

SELECT app.enable_catalog_rls(t::regclass) FROM unnest(ARRAY['exercises','exercise_muscle_groups','exercise_media']) AS t;
SELECT app.enable_tenant_rls(t::regclass, 'client_id') FROM unnest(ARRAY['training_routines','workout_logs']) AS t;
SELECT app.enable_tenant_rls(t::regclass) FROM unnest(ARRAY['routine_sessions','routine_exercises','workout_log_exercises']) AS t;

GRANT SELECT ON muscle_groups TO sn_app, sn_system;
GRANT SELECT, INSERT, UPDATE, DELETE ON exercises, exercise_muscle_groups, exercise_media, training_routines,
  routine_sessions, routine_exercises, workout_logs, workout_log_exercises TO sn_app, sn_system;

-- -----------------------------------------------------------------------------
-- El portal del cliente ve las imágenes de los ejercicios de su rutina: son
-- archivos de la organización sin cliente. La política restrictiva de files se
-- parte en una de lectura (que deja pasar esas imágenes) y tres de escritura
-- (iguales a la anterior: un cliente nunca escribe archivos que no son suyos).
-- -----------------------------------------------------------------------------
DROP POLICY client_scope ON files;
CREATE POLICY client_scope_read ON files AS RESTRICTIVE FOR SELECT
  USING ((SELECT app.current_client_id()) IS NULL
         OR client_id = (SELECT app.current_client_id())
         OR (client_id IS NULL AND purpose = 'exercise_media'));
CREATE POLICY client_scope_insert ON files AS RESTRICTIVE FOR INSERT
  WITH CHECK ((SELECT app.current_client_id()) IS NULL OR client_id = (SELECT app.current_client_id()));
CREATE POLICY client_scope_update ON files AS RESTRICTIVE FOR UPDATE
  USING ((SELECT app.current_client_id()) IS NULL OR client_id = (SELECT app.current_client_id()))
  WITH CHECK ((SELECT app.current_client_id()) IS NULL OR client_id = (SELECT app.current_client_id()));
CREATE POLICY client_scope_delete ON files AS RESTRICTIVE FOR DELETE
  USING ((SELECT app.current_client_id()) IS NULL OR client_id = (SELECT app.current_client_id()));

-- -----------------------------------------------------------------------------
-- Permisos nuevos para los roles base de las organizaciones que ya existen
-- (las nuevas los reciben del catálogo BASE_ROLES de packages/shared).
-- -----------------------------------------------------------------------------
INSERT INTO role_permissions (organization_id, role_id, permission)
SELECT r.organization_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES
    ('owner', 'training.exercises.manage'), ('owner', 'training.routines.read'), ('owner', 'training.routines.write'),
    ('trainer', 'training.exercises.manage'), ('trainer', 'training.routines.read'), ('trainer', 'training.routines.write'),
    ('nutritionist', 'training.routines.read')
  ) AS p(role_key, permission) ON p.role_key = r.key
ON CONFLICT DO NOTHING;
