-- =============================================================================
-- 0010 · Fase 2, entrega 5: citas (servicios, horario de atención y agenda)
--
-- Cambios respecto al diseño de db/schema.sql (sección 11):
-- 1. appointments no lleva lead_id todavía: las solicitudes del sitio público
--    son de la fase 3 (D87). Por ahora toda cita es de un cliente.
-- 2. appointments guarda quién canceló (cancelled_by) y cuándo se mandó el
--    recordatorio del día antes (reminded_at); al cambiar la hora se borra.
-- 3. El portal calcula los espacios libres de un profesional con la función
--    app.professional_busy(): el cliente no ve las citas de otros (RLS), solo
--    las horas ocupadas, sin datos de nadie (D93).
-- 4. Los avisos tienen una categoría nueva, «appointments».
-- =============================================================================

CREATE TABLE services (
  organization_id  uuid NOT NULL REFERENCES organizations(id),
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  name             text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  description      text,
  specialty_code   text REFERENCES specialties(code),
  duration_min     smallint CHECK (duration_min BETWEEN 10 AND 480),
  price            numeric(12,2) CHECK (price >= 0),
  currency         char(3),
  is_visible       boolean NOT NULL DEFAULT true,
  sort_order       smallint NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id)
);
COMMENT ON TABLE services IS 'Fase 2. Servicios que ofrece la organización (consulta inicial, control, plan de entrenamiento).';

CREATE TABLE membership_availability (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  membership_id    uuid NOT NULL,
  day_of_week      smallint NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  start_time       time NOT NULL,
  end_time         time NOT NULL CHECK (end_time > start_time),
  slot_minutes     smallint NOT NULL DEFAULT 30 CHECK (slot_minutes BETWEEN 10 AND 240),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, membership_id) REFERENCES memberships(organization_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE membership_availability IS 'Fase 2. Horario de atención de cada profesional para ofrecer citas (horas en la zona de la organización; día 1 = lunes).';
CREATE INDEX membership_availability_member_idx ON membership_availability (organization_id, membership_id, day_of_week);

CREATE TABLE appointments (
  organization_id   uuid NOT NULL,
  id                uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id         uuid NOT NULL,
  membership_id     uuid NOT NULL,
  service_id        uuid,
  starts_at         timestamptz NOT NULL,
  ends_at           timestamptz NOT NULL,
  status            text NOT NULL DEFAULT 'requested'
                    CHECK (status IN ('requested','confirmed','cancelled','completed','no_show')),
  mode              text NOT NULL DEFAULT 'in_person' CHECK (mode IN ('in_person','online')),
  location          text,
  meeting_url       text,
  notes             text,
  cancelled_reason  text,
  cancelled_by      uuid,
  reminded_at       timestamptz,
  created_by        uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, membership_id) REFERENCES memberships(organization_id, id),
  FOREIGN KEY (organization_id, service_id) REFERENCES services(organization_id, id),
  CHECK (ends_at > starts_at AND ends_at - starts_at <= interval '8 hours'),
  -- Un profesional no puede tener dos citas confirmadas que se traslapen.
  CONSTRAINT appointments_no_overlap EXCLUDE USING gist (
    organization_id WITH =, membership_id WITH =, tstzrange(starts_at, ends_at) WITH &&
  ) WHERE (status = 'confirmed')
);
COMMENT ON TABLE appointments IS 'Fase 2. Citas. El cliente las solicita desde el portal y el equipo las confirma; el visitante del sitio público llega en la fase 3.';
CREATE INDEX appointments_member_idx ON appointments (organization_id, membership_id, starts_at);
CREATE INDEX appointments_client_idx ON appointments (organization_id, client_id, starts_at DESC, id DESC);
-- Para el trabajador: citas confirmadas que todavía no tienen recordatorio.
CREATE INDEX appointments_remind_idx ON appointments (starts_at) WHERE status = 'confirmed' AND reminded_at IS NULL;

ALTER TABLE consultations
  ADD FOREIGN KEY (organization_id, appointment_id) REFERENCES appointments(organization_id, id);

CREATE TRIGGER services_touch BEFORE UPDATE ON services FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
CREATE TRIGGER appointments_touch BEFORE UPDATE ON appointments FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

-- Avisos: categoría nueva ------------------------------------------------------

ALTER TABLE notifications DROP CONSTRAINT notifications_category_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_category_check
  CHECK (category IN ('reminders','questionnaires','messages','plans','appointments','system'));
ALTER TABLE notification_preferences DROP CONSTRAINT notification_preferences_category_check;
ALTER TABLE notification_preferences ADD CONSTRAINT notification_preferences_category_check
  CHECK (category IN ('reminders','questionnaires','messages','plans','appointments','system'));

-- Seguridad ------------------------------------------------------------------

SELECT app.enable_tenant_rls('services'::regclass);
SELECT app.enable_tenant_rls('membership_availability'::regclass);
SELECT app.enable_tenant_rls('appointments'::regclass, 'client_id');

GRANT SELECT, INSERT, UPDATE, DELETE ON services, membership_availability, appointments TO sn_app, sn_system;

-- Horas ocupadas de un profesional, para que el portal muestre los espacios
-- libres sin ver las citas de otros clientes. Solo devuelve horas, de la
-- organización de la sesión; cuentan las citas confirmadas y las solicitadas.
CREATE OR REPLACE FUNCTION app.professional_busy(p_membership uuid, p_from timestamptz, p_to timestamptz)
RETURNS TABLE (starts_at timestamptz, ends_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, app AS $$
  SELECT a.starts_at, a.ends_at
    FROM appointments a
   WHERE a.organization_id = app.current_org_id()
     AND a.membership_id = p_membership
     AND a.status IN ('requested', 'confirmed')
     AND a.starts_at < p_to
     AND a.starts_at > p_from - interval '8 hours'  -- una cita dura hasta 8 horas: así usa el índice
     AND a.ends_at > p_from
     AND p_to - p_from <= interval '62 days'
   ORDER BY a.starts_at
$$;
REVOKE EXECUTE ON FUNCTION app.professional_busy(uuid, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.professional_busy(uuid, timestamptz, timestamptz) TO sn_app, sn_system;

-- Permisos ---------------------------------------------------------------------

INSERT INTO role_permissions (organization_id, role_id, permission)
SELECT r.organization_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES
          ('owner', 'appointments.manage'), ('owner', 'appointments.all'),
          ('nutritionist', 'appointments.manage'), ('trainer', 'appointments.manage'),
          ('assistant', 'appointments.manage'), ('assistant', 'appointments.all')
       ) AS p(role_key, permission)
    ON p.role_key = r.key
ON CONFLICT DO NOTHING;
