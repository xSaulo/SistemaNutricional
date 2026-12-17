-- =============================================================================
-- Migración 0008 · Fase 2, entrega 2: cuestionario semanal
--
-- Plantillas de cuestionario (la inicial de la plataforma y las propias de cada
-- organización, con versiones), el horario de cada cliente y sus respuestas.
-- Sale de la sección 9 de db/schema.sql con estos cambios (decisiones D70 a
-- D76 de docs/arquitectura.md):
--
-- 1. questionnaire_templates lleva code (llave de la semilla de la
--    plataforma), description, family_id (todas las versiones de una
--    plantilla comparten el id de la primera) y updated_at. Por familia hay a
--    lo sumo una versión publicada y un borrador.
-- 2. client_questionnaire_schedules: un horario por cliente, con starts_on
--    (desde cuándo corre; ancla la frecuencia cada N semanas) y created_by.
-- 3. questionnaire_responses: una respuesta por cliente y semana
--    (organization_id, client_id, period_start), sin importar la versión de
--    la plantilla; lleva updated_at.
-- 4. La lista de revisión pendiente se pagina por (submitted_at, id).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Plantillas: organization_id NULL = plantilla inicial de la plataforma
-- -----------------------------------------------------------------------------
CREATE TABLE questionnaire_templates (
  id                  uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  organization_id     uuid REFERENCES organizations(id),
  code                text,                          -- solo la plataforma: llave estable de la semilla
  family_id           uuid NOT NULL,                 -- id de la versión 1; lo comparten todas las versiones
  kind                text NOT NULL DEFAULT 'weekly_checkin' CHECK (kind IN ('weekly_checkin','intake','custom')),
  name                text NOT NULL,
  description         text,
  version             int NOT NULL DEFAULT 1,
  status              text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','retired')),
  parent_template_id  uuid REFERENCES questionnaire_templates(id),
  created_by          uuid,
  published_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (code IS NULL OR organization_id IS NULL)
);
COMMENT ON TABLE questionnaire_templates IS 'Fase 2. Plantillas de cuestionario versionadas: editar una publicada crea versión nueva, así las respuestas viejas siguen comparables.';
CREATE UNIQUE INDEX questionnaire_templates_platform_code_uq ON questionnaire_templates (code) WHERE organization_id IS NULL;
CREATE UNIQUE INDEX questionnaire_templates_one_published_uq ON questionnaire_templates (family_id) WHERE status = 'published';
CREATE UNIQUE INDEX questionnaire_templates_one_draft_uq ON questionnaire_templates (family_id) WHERE status = 'draft';
CREATE INDEX questionnaire_templates_org_idx ON questionnaire_templates (organization_id, kind, status);

CREATE TABLE questionnaire_questions (
  id               uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  template_id      uuid NOT NULL REFERENCES questionnaire_templates(id) ON DELETE CASCADE,
  organization_id  uuid REFERENCES organizations(id),   -- el de la plantilla (NULL en la plataforma)
  key              text NOT NULL,                 -- estable entre versiones: 'energy','sleep_quality','plan_adherence'
  prompt           text NOT NULL,
  question_type    text NOT NULL CHECK (question_type IN ('scale','number','text','long_text','yes_no',
                   'single_choice','multiple_choice')),
  scale_min        smallint,
  scale_max        smallint,
  options          jsonb,
  is_required      boolean NOT NULL DEFAULT false,
  sort_order       smallint NOT NULL DEFAULT 0,
  UNIQUE (template_id, key),
  CHECK (question_type <> 'scale' OR (scale_min IS NOT NULL AND scale_max IS NOT NULL AND scale_min < scale_max))
);
COMMENT ON TABLE questionnaire_questions IS 'Fase 2. Preguntas de la plantilla (escala 1 a 10, texto libre, opciones).';
CREATE INDEX questionnaire_questions_template_idx ON questionnaire_questions (template_id, sort_order);

-- -----------------------------------------------------------------------------
-- Horario de cada cliente
-- -----------------------------------------------------------------------------
CREATE TABLE client_questionnaire_schedules (
  organization_id        uuid NOT NULL,
  id                     uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id              uuid NOT NULL,
  template_id            uuid NOT NULL REFERENCES questionnaire_templates(id),
  day_of_week            smallint NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),   -- 1 = lunes, 7 = domingo
  send_time              time NOT NULL DEFAULT '08:00',
  every_n_weeks          smallint NOT NULL DEFAULT 1 CHECK (every_n_weeks BETWEEN 1 AND 8),
  response_window_hours  int NOT NULL DEFAULT 48 CHECK (response_window_hours BETWEEN 1 AND 336),
  starts_on              date NOT NULL,
  is_active              boolean NOT NULL DEFAULT true,
  next_send_at           timestamptz,
  created_by             uuid,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, client_id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id)
);
COMMENT ON TABLE client_questionnaire_schedules IS 'Fase 2. Día, hora, frecuencia y plazo del cuestionario de cada cliente (uno por cliente).';
CREATE INDEX client_questionnaire_schedules_due_idx ON client_questionnaire_schedules (next_send_at) WHERE is_active;
CREATE INDEX client_questionnaire_schedules_template_idx ON client_questionnaire_schedules (organization_id, template_id);

-- -----------------------------------------------------------------------------
-- Respuestas: una por cliente y semana
-- -----------------------------------------------------------------------------
CREATE TABLE questionnaire_responses (
  organization_id     uuid NOT NULL,
  id                  uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id           uuid NOT NULL,
  template_id         uuid NOT NULL REFERENCES questionnaire_templates(id),
  schedule_id         uuid,
  period_start        date NOT NULL,              -- lunes de la semana evaluada
  sent_at             timestamptz NOT NULL DEFAULT now(),
  due_at              timestamptz NOT NULL,
  submitted_at        timestamptz,
  status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','submitted','expired')),
  reviewed_by         uuid,
  reviewed_at         timestamptz,
  professional_notes  text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, client_id, period_start),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  CHECK (extract(isodow FROM period_start) = 1),
  CHECK (due_at > sent_at),
  CHECK ((status = 'submitted') = (submitted_at IS NOT NULL))
);
COMMENT ON TABLE questionnaire_responses IS 'Fase 2. Un cuestionario enviado a un cliente para una semana.';
CREATE INDEX questionnaire_responses_client_idx ON questionnaire_responses (organization_id, client_id, period_start DESC);
CREATE INDEX questionnaire_responses_to_review_idx ON questionnaire_responses (organization_id, submitted_at DESC, id DESC)
  WHERE status = 'submitted' AND reviewed_at IS NULL;
CREATE INDEX questionnaire_responses_due_idx ON questionnaire_responses (due_at) WHERE status = 'pending';

CREATE TABLE questionnaire_answers (
  organization_id  uuid NOT NULL,
  response_id      uuid NOT NULL,
  question_id      uuid NOT NULL REFERENCES questionnaire_questions(id),
  client_id        uuid NOT NULL,                 -- copias para comparar semanas sin JOIN
  question_key     text NOT NULL,
  period_start     date NOT NULL,
  value_number     numeric,
  value_text       text,
  value_json       jsonb,
  PRIMARY KEY (organization_id, response_id, question_id),
  FOREIGN KEY (organization_id, response_id) REFERENCES questionnaire_responses(organization_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE questionnaire_answers IS 'Fase 2. Respuestas. El índice por pregunta permite graficar "energía" o "sueño" semana a semana.';
CREATE INDEX questionnaire_answers_series_idx
  ON questionnaire_answers (organization_id, client_id, question_key, period_start DESC) INCLUDE (value_number);

-- -----------------------------------------------------------------------------
-- updated_at, bitácora y RLS
-- -----------------------------------------------------------------------------
CREATE TRIGGER questionnaire_templates_touch BEFORE UPDATE ON questionnaire_templates FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
CREATE TRIGGER client_questionnaire_schedules_touch BEFORE UPDATE ON client_questionnaire_schedules FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
CREATE TRIGGER questionnaire_responses_touch BEFORE UPDATE ON questionnaire_responses FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
CREATE TRIGGER client_questionnaire_schedules_audit AFTER INSERT OR UPDATE OR DELETE ON client_questionnaire_schedules
  FOR EACH ROW EXECUTE FUNCTION app.audit_row_change();
CREATE TRIGGER questionnaire_responses_audit AFTER UPDATE OR DELETE ON questionnaire_responses
  FOR EACH ROW EXECUTE FUNCTION app.audit_row_change();

SELECT app.enable_catalog_rls(t::regclass) FROM unnest(ARRAY['questionnaire_templates','questionnaire_questions']) AS t;
SELECT app.enable_tenant_rls(t::regclass, 'client_id')
  FROM unnest(ARRAY['client_questionnaire_schedules','questionnaire_responses','questionnaire_answers']) AS t;

GRANT SELECT, INSERT, UPDATE, DELETE ON questionnaire_templates, questionnaire_questions, client_questionnaire_schedules,
  questionnaire_responses, questionnaire_answers TO sn_app, sn_system;

-- -----------------------------------------------------------------------------
-- Permisos nuevos para los roles base de las organizaciones que ya existen
-- (las nuevas los reciben del catálogo BASE_ROLES de packages/shared).
-- -----------------------------------------------------------------------------
INSERT INTO role_permissions (organization_id, role_id, permission)
SELECT r.organization_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES
    ('owner', 'questionnaires.read'), ('owner', 'questionnaires.manage'),
    ('nutritionist', 'questionnaires.read'), ('nutritionist', 'questionnaires.manage'),
    ('trainer', 'questionnaires.read'), ('trainer', 'questionnaires.manage')
  ) AS p(role_key, permission) ON p.role_key = r.key
ON CONFLICT DO NOTHING;
