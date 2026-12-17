-- =============================================================================
-- 0009 · Fase 2, entrega 3: recordatorios y avisos (push, correo y bandeja)
--
-- Cambios respecto al diseño de db/schema.sql (sección 10):
-- 1. notifications guarda una fila por aviso, no una por canal: `channel` dice
--    por dónde sale (push, correo o solo la bandeja) y cambia a correo si el
--    push no llega (D80). `scheduled_for` es obligatorio: el trabajador lo usa
--    también como reserva mientras manda (D81). `attempts` cuenta los intentos.
-- 2. push_subscriptions es de la persona, no de la organización. Cada quien ve
--    y borra solo las suyas; registrar una pasa por una función, porque el
--    mismo teléfono puede quedar con otra persona.
-- 3. Cada quien ve solo sus avisos y sus preferencias, aunque sea de la misma
--    organización (políticas restrictivas por usuario).
-- 4. El esquema pgboss es de la cola de trabajos (pg-boss); sus tablas las
--    crea el trabajador con el rol sn_system.
-- =============================================================================

CREATE TABLE push_subscriptions (
  id               uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint         text NOT NULL UNIQUE,
  p256dh           text NOT NULL,
  auth_secret      text NOT NULL,
  user_agent       text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  last_success_at  timestamptz,
  failure_count    smallint NOT NULL DEFAULT 0,
  revoked_at       timestamptz
);
COMMENT ON TABLE push_subscriptions IS 'Fase 2. Dispositivos con push web (PWA). En iPhone requiere la app instalada en la pantalla de inicio.';
CREATE INDEX push_subscriptions_user_idx ON push_subscriptions (user_id) WHERE revoked_at IS NULL;

CREATE TABLE notification_preferences (
  organization_id  uuid NOT NULL REFERENCES organizations(id),
  user_id          uuid NOT NULL REFERENCES users(id),
  channel          text NOT NULL CHECK (channel IN ('push','email','in_app')),
  category         text NOT NULL CHECK (category IN ('reminders','questionnaires','messages','plans','system')),
  enabled          boolean NOT NULL DEFAULT true,
  quiet_start      time,
  quiet_end        time,
  PRIMARY KEY (organization_id, user_id, channel, category)
);
COMMENT ON TABLE notification_preferences IS 'Fase 2. Qué avisos quiere cada usuario y por qué canal. Sin fila, vale lo de DEFAULT_NOTIFICATION_PREFERENCES.';

CREATE TABLE reminder_rules (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id        uuid NOT NULL,
  item_type        text NOT NULL CHECK (item_type IN ('meal','water','supplement','workout','questionnaire','custom')),
  ref_id           uuid,
  title            text NOT NULL,
  time_of_day      time NOT NULL,
  days_of_week     smallint NOT NULL DEFAULT 127 CHECK (days_of_week BETWEEN 1 AND 127),
  grace_minutes    smallint NOT NULL DEFAULT 0 CHECK (grace_minutes BETWEEN 0 AND 240),
  channels         text[] NOT NULL DEFAULT '{push}',
  source           text NOT NULL DEFAULT 'plan' CHECK (source IN ('plan','manual')),
  is_active        boolean NOT NULL DEFAULT true,
  next_fire_at     timestamptz,
  last_fired_at    timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  CHECK (source = 'manual' OR ref_id IS NOT NULL)
);
COMMENT ON TABLE reminder_rules IS 'Fase 2. Recordatorios por cliente. Los del plan y la rutina vigentes se generan al publicar; los demás los crea el cliente o el equipo.';
CREATE INDEX reminder_rules_due_idx ON reminder_rules (next_fire_at) WHERE is_active;
CREATE INDEX reminder_rules_client_idx ON reminder_rules (organization_id, client_id, time_of_day);

CREATE TABLE notifications (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  created_at       timestamptz NOT NULL DEFAULT now(),
  user_id          uuid NOT NULL,
  client_id        uuid,
  category         text NOT NULL CHECK (category IN ('reminders','questionnaires','messages','plans','system')),
  title            text NOT NULL,
  body             text,
  data             jsonb NOT NULL DEFAULT '{}',   -- {"url": "/portal/checklist"}
  channel          text NOT NULL CHECK (channel IN ('push','email','in_app')),
  status           text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','read','cancelled')),
  dedupe_key       text,                          -- evita avisar dos veces lo mismo
  scheduled_for    timestamptz NOT NULL DEFAULT now(),
  attempts         smallint NOT NULL DEFAULT 0,
  sent_at          timestamptz,
  read_at          timestamptz,
  error            text,
  PRIMARY KEY (organization_id, created_at, id)
) PARTITION BY RANGE (created_at);
COMMENT ON TABLE notifications IS 'Fase 2. Avisos: la bandeja de cada persona y la cola de envío por push o correo. Particionada por mes.';
CREATE INDEX notifications_inbox_idx ON notifications (organization_id, user_id, created_at DESC, id DESC);
CREATE INDEX notifications_unread_idx ON notifications (organization_id, user_id) WHERE read_at IS NULL;
CREATE INDEX notifications_dedupe_idx ON notifications (organization_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX notifications_queue_idx ON notifications (scheduled_for) WHERE status = 'queued';

CREATE TABLE IF NOT EXISTS notifications_default PARTITION OF notifications DEFAULT;
SELECT app.ensure_monthly_partitions('notifications'::regclass, 3);

CREATE TRIGGER reminder_rules_touch BEFORE UPDATE ON reminder_rules FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

-- Seguridad ------------------------------------------------------------------

SELECT app.enable_tenant_rls('reminder_rules'::regclass, 'client_id');
SELECT app.enable_tenant_rls('notifications'::regclass);
SELECT app.enable_tenant_rls('notification_preferences'::regclass);

-- Dentro de la organización, cada quien ve solo lo suyo.
CREATE POLICY own_rows ON notifications AS RESTRICTIVE
  USING (user_id = (SELECT app.current_user_id())) WITH CHECK (true);
CREATE POLICY own_rows ON notification_preferences AS RESTRICTIVE
  USING (user_id = (SELECT app.current_user_id())) WITH CHECK (user_id = (SELECT app.current_user_id()));

ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY own_rows ON push_subscriptions
  USING (user_id = (SELECT app.current_user_id())) WITH CHECK (user_id = (SELECT app.current_user_id()));

-- Registrar un dispositivo: si el navegador ya estaba registrado (por ejemplo,
-- otra persona usó el mismo teléfono), pasa a la persona de la sesión.
CREATE OR REPLACE FUNCTION app.register_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_id uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'register_push_subscription sin usuario en la sesión';
  END IF;
  INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth_secret, user_agent)
  VALUES (v_user, p_endpoint, p_p256dh, p_auth, p_user_agent)
  ON CONFLICT (endpoint) DO UPDATE
     SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth_secret = EXCLUDED.auth_secret,
         user_agent = EXCLUDED.user_agent, revoked_at = NULL, failure_count = 0
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE EXECUTE ON FUNCTION app.register_push_subscription(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.register_push_subscription(text, text, text, text) TO sn_app, sn_system;

GRANT SELECT, INSERT, UPDATE, DELETE ON reminder_rules, notifications, notification_preferences TO sn_app, sn_system;
GRANT SELECT, UPDATE, DELETE ON push_subscriptions TO sn_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON push_subscriptions TO sn_system;

-- Cola de trabajos (pg-boss). El trabajador crea sus tablas con sn_system.
CREATE SCHEMA IF NOT EXISTS pgboss;
GRANT USAGE, CREATE ON SCHEMA pgboss TO sn_system;

-- Permisos ---------------------------------------------------------------------

INSERT INTO role_permissions (organization_id, role_id, permission)
SELECT r.organization_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES ('owner', 'reminders.manage'), ('nutritionist', 'reminders.manage'), ('trainer', 'reminders.manage')) AS p(role_key, permission)
    ON p.role_key = r.key
ON CONFLICT DO NOTHING;
