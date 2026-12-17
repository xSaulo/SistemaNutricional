-- =============================================================================
-- 0015 · Fotos de progreso (fase 3)
--
-- 1. progress_photos: una fila por foto, con el archivo en `files`
--    (purpose = 'progress_photo'), la fecha en que se tomó y la pose. Retirar
--    una foto la oculta (`deleted_at`); el archivo se conserva como el resto
--    del expediente.
-- 2. Verlas y subirlas exige el consentimiento vigente de tipo
--    `progress_photos` (lo revisa la API) y los permisos nuevos photos.read y
--    photos.manage.
-- =============================================================================

CREATE TABLE progress_photos (
  organization_id    uuid NOT NULL,
  id                 uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id          uuid NOT NULL,
  file_id            uuid NOT NULL,
  taken_on           date NOT NULL,
  pose               text CHECK (pose IN ('front','side','back','other')),
  notes              text CHECK (length(notes) <= 500),
  uploaded_by        uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  deleted_at         timestamptz,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, file_id) REFERENCES files(organization_id, id)
);
COMMENT ON TABLE progress_photos IS 'Fase 3. Fotos de progreso. Solo visibles con consentimiento vigente de tipo progress_photos y permiso photos.read.';
CREATE INDEX progress_photos_client_idx ON progress_photos (organization_id, client_id, taken_on DESC, id DESC) WHERE deleted_at IS NULL;

CREATE TRIGGER progress_photos_audit AFTER INSERT OR UPDATE OR DELETE ON progress_photos
  FOR EACH ROW EXECUTE FUNCTION app.audit_row_change();

SELECT app.enable_tenant_rls('progress_photos'::regclass, 'client_id');
GRANT SELECT, INSERT, UPDATE ON progress_photos TO sn_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON progress_photos TO sn_system;

-- Permisos ---------------------------------------------------------------------

INSERT INTO role_permissions (organization_id, role_id, permission)
SELECT r.organization_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES ('owner', 'photos.read'), ('owner', 'photos.manage'),
               ('nutritionist', 'photos.read'), ('nutritionist', 'photos.manage'),
               ('trainer', 'photos.read'), ('trainer', 'photos.manage')) AS p(role_key, permission)
    ON p.role_key = r.key
ON CONFLICT DO NOTHING;
