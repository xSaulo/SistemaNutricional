-- =============================================================================
-- 0016 · Reportes de equipos: InBody (fase 3)
--
-- 1. device_report_formats: catálogo de lectores. Los de la plataforma
--    (organization_id NULL) son la hoja de resultados de InBody en PDF y el CSV
--    que exporta LookinBody. Un formato nuevo es un lector en el código y una
--    fila aquí.
-- 2. device_reports: el archivo subido y lo que leyó el lector. Nada entra al
--    expediente hasta que el profesional revisa los valores y confirma; al
--    confirmar se crea una toma de medidas con source = 'device_report'.
--    Descartar deja el reporte y el archivo, sin medidas.
-- =============================================================================

CREATE TABLE device_report_formats (
  id               uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  organization_id  uuid REFERENCES organizations(id),
  code             text NOT NULL,
  vendor           text NOT NULL,
  model            text NOT NULL,
  parser_key       text NOT NULL,
  parser_version   int NOT NULL DEFAULT 1,
  field_mapping    jsonb NOT NULL DEFAULT '{}',
  is_active        boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE device_report_formats IS 'Fase 3. Formatos de reportes de equipos soportados. Un formato nuevo = un lector en código + una fila aquí.';
CREATE UNIQUE INDEX device_report_formats_code_uq
  ON device_report_formats (coalesce(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), code);
SELECT app.enable_catalog_rls('device_report_formats'::regclass);
GRANT SELECT ON device_report_formats TO sn_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON device_report_formats TO sn_system;

INSERT INTO device_report_formats (organization_id, code, vendor, model, parser_key)
VALUES (NULL, 'inbody_sheet', 'InBody', 'Hoja de resultados (PDF)', 'inbody_sheet'),
       (NULL, 'lookinbody_csv', 'InBody', 'Exportación de LookinBody (CSV)', 'lookinbody_csv');

CREATE TABLE device_reports (
  organization_id         uuid NOT NULL,
  id                      uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id               uuid NOT NULL,
  file_id                 uuid NOT NULL,
  format_id               uuid REFERENCES device_report_formats(id),
  status                  text NOT NULL DEFAULT 'needs_review'
                          CHECK (status IN ('uploaded','parsing','needs_review','confirmed','failed','discarded')),
  extracted               jsonb,
  measured_at             timestamptz,
  measurement_session_id  uuid,
  error                   text,
  uploaded_by             uuid,
  reviewed_by             uuid,
  created_at              timestamptz NOT NULL DEFAULT now(),
  confirmed_at            timestamptz,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, file_id) REFERENCES files(organization_id, id),
  FOREIGN KEY (organization_id, measurement_session_id) REFERENCES measurement_sessions(organization_id, id),
  CHECK (status <> 'confirmed' OR measurement_session_id IS NOT NULL)
);
COMMENT ON TABLE device_reports IS 'Fase 3. PDF de InBody u otro equipo. El profesional revisa lo extraído antes de que entre al expediente.';
CREATE INDEX device_reports_client_idx ON device_reports (organization_id, client_id, created_at DESC, id DESC);

CREATE TRIGGER device_reports_audit AFTER INSERT OR UPDATE OR DELETE ON device_reports
  FOR EACH ROW EXECUTE FUNCTION app.audit_row_change();

SELECT app.enable_tenant_rls('device_reports'::regclass, 'client_id');
GRANT SELECT, INSERT, UPDATE ON device_reports TO sn_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON device_reports TO sn_system;

-- La toma de medidas recuerda de qué reporte salió.
ALTER TABLE measurement_sessions
  ADD FOREIGN KEY (organization_id, device_report_id) REFERENCES device_reports(organization_id, id);
