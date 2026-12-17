-- =============================================================================
-- 0011 · Guías para el cliente (fase 2)
--
-- 1. learning_resources: guías de cómo pesar alimentos y medir porciones. Es
--    un catálogo: las de la plataforma (organization_id NULL) las ve todo el
--    mundo y no se editan; cada organización escribe las suyas o copia una de
--    la plataforma para ajustarla. Una copia (based_on_id) reemplaza a la de
--    la plataforma en el portal de esa organización, publicada o no (D95).
-- 2. Permiso learning.manage para escribir guías.
-- =============================================================================

CREATE TABLE learning_resources (
  id               uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  organization_id  uuid REFERENCES organizations(id),   -- NULL = de la plataforma
  code             text,                                 -- solo la plataforma: llave estable de la semilla
  based_on_id      uuid REFERENCES learning_resources(id),
  category         text NOT NULL CHECK (category IN ('food_weighing','portion_guide','hydration','training','general')),
  title            text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  summary          text CHECK (length(summary) <= 300),
  body_md          text NOT NULL CHECK (length(body_md) BETWEEN 1 AND 20000),
  is_published     boolean NOT NULL DEFAULT false,
  sort_order       smallint NOT NULL DEFAULT 0,
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (code IS NULL OR organization_id IS NULL),
  CHECK (based_on_id IS NULL OR organization_id IS NOT NULL)
);
COMMENT ON TABLE learning_resources IS 'Fase 2. Guías para el cliente: pesar alimentos en gramos, medir porciones con tazas, medidas caseras y la mano, agua. Texto con formato sencillo e ilustraciones de la plataforma.';
CREATE UNIQUE INDEX learning_resources_platform_code_uq ON learning_resources (code) WHERE organization_id IS NULL;
CREATE UNIQUE INDEX learning_resources_copy_uq ON learning_resources (organization_id, based_on_id) WHERE based_on_id IS NOT NULL;
CREATE INDEX learning_resources_org_idx ON learning_resources (organization_id, sort_order) WHERE organization_id IS NOT NULL;
CREATE TRIGGER learning_resources_touch BEFORE UPDATE ON learning_resources FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

SELECT app.enable_catalog_rls('learning_resources'::regclass);
GRANT SELECT, INSERT, UPDATE, DELETE ON learning_resources TO sn_app;
GRANT SELECT ON learning_resources TO sn_system;

INSERT INTO role_permissions (organization_id, role_id, permission)
SELECT r.organization_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES ('owner', 'learning.manage'), ('nutritionist', 'learning.manage'), ('trainer', 'learning.manage')) AS p(role_key, permission)
    ON p.role_key = r.key
ON CONFLICT DO NOTHING;
