-- =============================================================================
-- Fase 3 · IA de apoyo (D124 a D128)
--
-- ai_requests: una fila por cada pedido a la IA (o intento bloqueado). Sirve
-- para el límite del plan, el costo y la trazabilidad. No guarda lo enviado ni
-- lo recibido.
--
-- ai_summaries: el borrador que devuelve la IA. Lo revisa el profesional: puede
-- corregirlo, marcarlo como revisado o descartarlo. Nunca se borra (es parte del
-- expediente); descartar lo oculta.
--
-- El contador mensual vive en organization_usage.ai_requests_month y lo mueve
-- un disparador al guardar un pedido que llegó al proveedor.
-- =============================================================================

CREATE TABLE ai_requests (
  organization_id  uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  created_at       timestamptz NOT NULL DEFAULT now(),
  user_id          uuid,
  client_id        uuid,
  feature          text NOT NULL CHECK (feature IN ('record_summary','restriction_check','progress_summary','plan_assist')),
  provider         text NOT NULL,
  model            text NOT NULL,
  input_tokens     int,
  output_tokens    int,
  cost_usd         numeric(10,6),
  latency_ms       int,
  status           text NOT NULL CHECK (status IN ('ok','error','blocked_no_consent','blocked_limit','refused')),
  error            text CHECK (char_length(error) <= 300),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id)
);
COMMENT ON TABLE ai_requests IS 'Fase 3. Uso de IA por organización: costo, límites del plan y trazabilidad. No guarda el contenido enviado.';
CREATE INDEX ai_requests_org_idx ON ai_requests (organization_id, created_at DESC);

SELECT app.enable_tenant_rls('ai_requests');
GRANT SELECT, INSERT ON ai_requests TO sn_app;
GRANT SELECT, DELETE ON ai_requests TO sn_system;

CREATE TABLE ai_summaries (
  organization_id  uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id        uuid NOT NULL,
  feature          text NOT NULL CHECK (feature IN ('record_summary','restriction_check','progress_summary','plan_assist')),
  status           text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','reviewed','discarded')),
  period_from      date,
  period_to        date,
  generated_md     text NOT NULL CHECK (char_length(generated_md) <= 12000),
  content_md       text NOT NULL CHECK (char_length(content_md) BETWEEN 1 AND 12000),
  source_refs      jsonb NOT NULL DEFAULT '[]',   -- de qué partes salió (trazabilidad)
  ai_request_id    uuid NOT NULL,
  model            text NOT NULL,
  created_by       uuid,
  reviewed_by      uuid,
  reviewed_at      timestamptz,
  discarded_by     uuid,
  discarded_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, ai_request_id) REFERENCES ai_requests(organization_id, id),
  CHECK (status <> 'reviewed' OR reviewed_at IS NOT NULL),
  CHECK (status <> 'discarded' OR discarded_at IS NOT NULL)
);
COMMENT ON TABLE ai_summaries IS 'Fase 3. Resúmenes de apoyo generados por IA. Son borradores que el profesional revisa; no diagnostican.';
CREATE INDEX ai_summaries_client_idx ON ai_summaries (organization_id, client_id, created_at DESC, id DESC);

CREATE TRIGGER ai_summaries_touch BEFORE UPDATE ON ai_summaries
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
CREATE TRIGGER ai_summaries_audit AFTER INSERT OR UPDATE OR DELETE ON ai_summaries
  FOR EACH ROW EXECUTE FUNCTION app.audit_row_change();

-- El portal del cliente no los ve (son notas de trabajo del equipo).
SELECT app.enable_tenant_rls('ai_summaries');
GRANT SELECT, INSERT, UPDATE ON ai_summaries TO sn_app;
GRANT SELECT ON ai_summaries TO sn_system;

-- -----------------------------------------------------------------------------
-- Contador mensual
-- -----------------------------------------------------------------------------

-- Pedidos a la IA usados en el mes en curso (0 si el contador es de otro mes).
-- El tope sale de app.plan_limit(org, 'ai_requests_month'); la API usa el de
-- su configuración cuando el plan no lo fija. El disparador suma después.
CREATE OR REPLACE FUNCTION app.ai_requests_used(p_org uuid) RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, app AS $$
  SELECT CASE WHEN u.usage_month = date_trunc('month', now())::date THEN u.ai_requests_month ELSE 0 END
    FROM organization_usage u
   WHERE u.organization_id = p_org
$$;
REVOKE ALL ON FUNCTION app.ai_requests_used(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.ai_requests_used(uuid) TO sn_app, sn_system;

-- Suma un pedido al mes en curso; si cambió el mes, empieza de cero. No lanza
-- plan_limit: el pedido ya se pagó al proveedor, así que se guarda igual.
CREATE OR REPLACE FUNCTION app.track_ai_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app AS $$
DECLARE
  v_month date := date_trunc('month', now())::date;
BEGIN
  IF NEW.status NOT IN ('ok', 'error', 'refused') THEN
    RETURN NEW;
  END IF;
  INSERT INTO organization_usage (organization_id) VALUES (NEW.organization_id) ON CONFLICT (organization_id) DO NOTHING;
  UPDATE organization_usage
     SET ai_requests_month = CASE WHEN usage_month = v_month THEN ai_requests_month + 1 ELSE 1 END,
         usage_month = v_month,
         updated_at = now()
   WHERE organization_id = NEW.organization_id;
  RETURN NEW;
END $$;

CREATE TRIGGER ai_requests_track AFTER INSERT ON ai_requests
  FOR EACH ROW EXECUTE FUNCTION app.track_ai_request();

-- -----------------------------------------------------------------------------
-- Permiso
-- -----------------------------------------------------------------------------

INSERT INTO role_permissions (organization_id, role_id, permission)
SELECT r.organization_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES ('owner', 'ai.use'), ('nutritionist', 'ai.use'), ('trainer', 'ai.use')) AS p(role_key, permission)
    ON p.role_key = r.key
ON CONFLICT DO NOTHING;
