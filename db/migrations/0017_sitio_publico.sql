-- =============================================================================
-- 0017 · Sitio público y solicitudes de contacto (fase 3)
--
-- 1. public_sites: una fila por organización con la página de presentación
--    (titular, quiénes somos, contacto, redes, secciones y SEO). Solo se
--    muestra cuando está publicada; sin fila, la dirección va al ingreso.
-- 2. leads: las solicitudes que deja un visitante en el formulario del sitio.
--    Las atiende quien tenga el permiso nuevo leads.manage; al convertirla se
--    crea el cliente como prospecto y la solicitud queda ligada a él.
-- 3. El trabajador borra las solicitudes descartadas a los 90 días y las que
--    nadie convirtió al año (D123): son datos de contacto de alguien que no es
--    cliente.
-- =============================================================================

CREATE TABLE public_sites (
  organization_id  uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  is_published     boolean NOT NULL DEFAULT false,
  headline         text CHECK (length(headline) <= 160),
  about_md         text CHECK (length(about_md) <= 4000),
  contact_email    citext,
  contact_phone    text CHECK (length(contact_phone) <= 40),
  whatsapp         text CHECK (length(whatsapp) <= 40),
  address          text CHECK (length(address) <= 300),
  social_links     jsonb NOT NULL DEFAULT '{}',
  sections         jsonb NOT NULL DEFAULT '["services","contact_form"]',
  seo              jsonb NOT NULL DEFAULT '{}',
  published_at     timestamptz,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  updated_by       uuid
);
COMMENT ON TABLE public_sites IS 'Fase 3. Página pública de presentación de la organización.';

CREATE TRIGGER public_sites_touch BEFORE UPDATE ON public_sites FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
CREATE TRIGGER public_sites_audit AFTER INSERT OR UPDATE OR DELETE ON public_sites
  FOR EACH ROW EXECUTE FUNCTION app.audit_row_change();

-- 1 a 1 con la organización, igual que organization_branding.
ALTER TABLE public_sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public_sites FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON public_sites
  USING (organization_id = (SELECT app.current_org_id()))
  WITH CHECK (organization_id = (SELECT app.current_org_id()));
GRANT SELECT, INSERT, UPDATE ON public_sites TO sn_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public_sites TO sn_system;

CREATE TABLE leads (
  organization_id      uuid NOT NULL REFERENCES organizations(id),
  id                   uuid NOT NULL DEFAULT app.uuid_v7(),
  full_name            text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 1 AND 120),
  email                citext,
  phone                text CHECK (length(phone) <= 40),
  message              text CHECK (length(message) <= 1000),
  service_id           uuid,
  source               text NOT NULL DEFAULT 'public_site' CHECK (source IN ('public_site','whatsapp','referral','other')),
  status               text NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','converted','discarded')),
  consent_contact      boolean NOT NULL DEFAULT false,
  converted_client_id  uuid,
  handled_by           uuid,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, service_id) REFERENCES services(organization_id, id),
  FOREIGN KEY (organization_id, converted_client_id) REFERENCES clients(organization_id, id),
  CHECK (email IS NOT NULL OR phone IS NOT NULL),
  CHECK (status <> 'converted' OR converted_client_id IS NOT NULL)
);
COMMENT ON TABLE leads IS 'Fase 3. Solicitudes de información desde el sitio público.';
CREATE INDEX leads_status_idx ON leads (organization_id, status, created_at DESC, id DESC);
CREATE INDEX leads_created_idx ON leads (organization_id, created_at DESC, id DESC);

CREATE TRIGGER leads_touch BEFORE UPDATE ON leads FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
CREATE TRIGGER leads_audit AFTER INSERT OR UPDATE OR DELETE ON leads
  FOR EACH ROW EXECUTE FUNCTION app.audit_row_change();

SELECT app.enable_tenant_rls('leads'::regclass);
GRANT SELECT, INSERT, UPDATE ON leads TO sn_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON leads TO sn_system;

-- Permisos ---------------------------------------------------------------------

INSERT INTO role_permissions (organization_id, role_id, permission)
SELECT r.organization_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES ('owner', 'leads.manage'), ('nutritionist', 'leads.manage'), ('assistant', 'leads.manage')) AS p(role_key, permission)
    ON p.role_key = r.key
ON CONFLICT DO NOTHING;
