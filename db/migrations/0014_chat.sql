-- =============================================================================
-- 0014 · Chat entre el cliente y su equipo (fase 3)
--
-- 1. conversations: una por cliente, se crea con el primer mensaje o al abrir
--    el chat. Cambio respecto a db/schema.sql: `last_message_by` guarda quién
--    mandó el último mensaje, para saber qué chats tiene cada quien sin leer
--    sin contar mensajes (D107).
-- 2. conversation_participants: hasta dónde leyó cada persona. La fila se crea
--    al leer o escribir por primera vez.
-- 3. messages: particionada por mes, se pagina por fecha (keyset). Por ahora
--    solo texto; `attachment_file_ids`, `edited_at` y `deleted_at` quedan sin
--    uso (D106).
-- 4. Permiso messages.manage para leer y contestar los chats de los clientes
--    que cada quien puede ver.
-- =============================================================================

CREATE TABLE conversations (
  organization_id   uuid NOT NULL,
  id                uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id         uuid NOT NULL,
  status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  last_message_at   timestamptz,
  last_message_by   uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, client_id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id)
);
COMMENT ON TABLE conversations IS 'Fase 3. Un chat por cliente con su equipo de profesionales.';
CREATE INDEX conversations_recent_idx ON conversations (organization_id, last_message_at DESC, id DESC) WHERE last_message_at IS NOT NULL;

CREATE TABLE conversation_participants (
  organization_id  uuid NOT NULL,
  conversation_id  uuid NOT NULL,
  user_id          uuid NOT NULL REFERENCES users(id),
  role             text NOT NULL CHECK (role IN ('client','professional')),
  last_read_at     timestamptz,
  muted            boolean NOT NULL DEFAULT false,
  PRIMARY KEY (organization_id, conversation_id, user_id),
  FOREIGN KEY (organization_id, conversation_id) REFERENCES conversations(organization_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE conversation_participants IS 'Fase 3. Hasta dónde leyó cada persona cada chat.';
CREATE INDEX conversation_participants_user_idx ON conversation_participants (organization_id, user_id);

CREATE TABLE messages (
  organization_id      uuid NOT NULL,
  id                   uuid NOT NULL DEFAULT app.uuid_v7(),
  created_at           timestamptz NOT NULL DEFAULT now(),
  conversation_id      uuid NOT NULL,
  client_id            uuid NOT NULL,
  sender_user_id       uuid NOT NULL,
  body                 text CHECK (length(body) <= 4000),
  attachment_file_ids  uuid[] NOT NULL DEFAULT '{}',
  edited_at            timestamptz,
  deleted_at           timestamptz,
  PRIMARY KEY (organization_id, created_at, id)
) PARTITION BY RANGE (created_at);
COMMENT ON TABLE messages IS 'Fase 3. Mensajes del chat. Particionada por mes; se pagina por fecha (keyset), nunca con OFFSET.';
CREATE INDEX messages_conversation_idx ON messages (organization_id, conversation_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS messages_default PARTITION OF messages DEFAULT;
SELECT app.ensure_monthly_partitions('messages'::regclass, 3);

-- Seguridad ------------------------------------------------------------------

SELECT app.enable_tenant_rls('conversations'::regclass, 'client_id');
SELECT app.enable_tenant_rls('messages'::regclass, 'client_id');
SELECT app.enable_tenant_rls('conversation_participants'::regclass);

-- En el portal, el cliente ve solo las filas de su propio chat.
CREATE POLICY client_scope ON conversation_participants AS RESTRICTIVE
  USING ((SELECT app.current_client_id()) IS NULL
         OR EXISTS (SELECT 1 FROM conversations c
                     WHERE c.organization_id = conversation_participants.organization_id
                       AND c.id = conversation_participants.conversation_id
                       AND c.client_id = (SELECT app.current_client_id())));

-- Cada quien marca solo su propia lectura.
CREATE POLICY own_read_state ON conversation_participants AS RESTRICTIVE FOR UPDATE
  USING (user_id = (SELECT app.current_user_id())) WITH CHECK (user_id = (SELECT app.current_user_id()));
CREATE POLICY own_read_state_insert ON conversation_participants AS RESTRICTIVE FOR INSERT
  WITH CHECK (user_id = (SELECT app.current_user_id()));

-- Nadie escribe a nombre de otro.
CREATE POLICY own_sender ON messages AS RESTRICTIVE FOR INSERT
  WITH CHECK (sender_user_id = (SELECT app.current_user_id()));

GRANT SELECT, INSERT, UPDATE ON conversations, conversation_participants, messages TO sn_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON conversations, conversation_participants, messages TO sn_system;

-- Permisos ---------------------------------------------------------------------

INSERT INTO role_permissions (organization_id, role_id, permission)
SELECT r.organization_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES ('owner', 'messages.manage'), ('nutritionist', 'messages.manage'), ('trainer', 'messages.manage')) AS p(role_key, permission)
    ON p.role_key = r.key
ON CONFLICT DO NOTHING;
