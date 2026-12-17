-- =============================================================================
-- 0012 · Datos del titular (fase 2)
--
-- 1. data_export_requests: exportación de los datos de un cliente (derecho de
--    acceso y portabilidad). La pide el cliente en el portal o el equipo; el
--    trabajador arma un ZIP (datos.json, documentos y un LEEME) y lo guarda
--    como archivo `export`, que vence a los 7 días (D98, D99). La exportación
--    de toda la organización queda para cuando exista la cancelación (D101).
-- 2. data_subject_requests: solicitudes del cliente sobre sus datos (acceso,
--    rectificación, supresión, portabilidad, retiro del consentimiento) con
--    fecha límite en días hábiles (D100).
-- 3. Permiso privacy.manage.
-- =============================================================================

CREATE TABLE data_export_requests (
  organization_id  uuid NOT NULL REFERENCES organizations(id),
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  scope            text NOT NULL DEFAULT 'client' CHECK (scope IN ('organization','client')),
  client_id        uuid,
  requested_by     uuid REFERENCES users(id),
  requested_from   text NOT NULL CHECK (requested_from IN ('portal','team')),
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','ready','failed','expired')),
  attempts         smallint NOT NULL DEFAULT 0,
  file_id          uuid,
  size_bytes       bigint,
  error            text,
  expires_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  started_at       timestamptz,
  completed_at     timestamptz,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, file_id) REFERENCES files(organization_id, id),
  CHECK (scope <> 'client' OR client_id IS NOT NULL)
);
COMMENT ON TABLE data_export_requests IS 'Fase 2. Exportación de datos: de un cliente (derecho de acceso y portabilidad) o, más adelante, de toda la organización (al cancelar).';
CREATE INDEX data_export_requests_client_idx ON data_export_requests (organization_id, client_id, created_at DESC);
-- El trabajador toma las pendientes (y las que quedaron a medias) de todas las organizaciones.
CREATE INDEX data_export_requests_queue_idx ON data_export_requests (created_at) WHERE status IN ('pending','processing');
CREATE INDEX data_export_requests_expire_idx ON data_export_requests (expires_at) WHERE status = 'ready';

CREATE TABLE data_subject_requests (
  organization_id  uuid NOT NULL REFERENCES organizations(id),
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id        uuid NOT NULL,
  request_type     text NOT NULL CHECK (request_type IN ('access','rectification','deletion','portability','consent_revocation')),
  status           text NOT NULL DEFAULT 'received' CHECK (status IN ('received','in_progress','resolved','rejected')),
  channel          text NOT NULL CHECK (channel IN ('portal','team')),
  details          text CHECK (length(details) <= 2000),
  received_at      timestamptz NOT NULL DEFAULT now(),
  due_on           date NOT NULL,
  created_by       uuid REFERENCES users(id),
  resolved_at      timestamptz,
  resolved_by      uuid REFERENCES users(id),
  resolution_notes text CHECK (length(resolution_notes) <= 2000),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  CHECK ((status IN ('resolved','rejected')) = (resolved_at IS NOT NULL))
);
COMMENT ON TABLE data_subject_requests IS 'Fase 2. Solicitudes del cliente sobre sus datos (acceso, rectificación, supresión, portabilidad, retiro del consentimiento) con fecha límite de respuesta.';
CREATE INDEX data_subject_requests_open_idx ON data_subject_requests (organization_id, due_on, id) WHERE status IN ('received','in_progress');
CREATE INDEX data_subject_requests_client_idx ON data_subject_requests (organization_id, client_id, received_at DESC);
CREATE INDEX data_subject_requests_closed_idx ON data_subject_requests (organization_id, received_at DESC, id DESC) WHERE status IN ('resolved','rejected');
CREATE TRIGGER data_subject_requests_touch BEFORE UPDATE ON data_subject_requests FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

SELECT app.enable_tenant_rls('data_export_requests'::regclass, 'client_id');
SELECT app.enable_tenant_rls('data_subject_requests'::regclass, 'client_id');
GRANT SELECT, INSERT, UPDATE ON data_export_requests, data_subject_requests TO sn_app, sn_system;

INSERT INTO role_permissions (organization_id, role_id, permission)
SELECT r.organization_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES ('owner', 'privacy.manage'), ('nutritionist', 'privacy.manage')) AS p(role_key, permission)
    ON p.role_key = r.key
ON CONFLICT DO NOTHING;
