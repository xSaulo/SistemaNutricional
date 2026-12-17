-- =============================================================================
-- 0013 · Segundo factor (fase 2)
--
-- 1. user_mfa_factors: el secreto de la app autenticadora (TOTP) de cada
--    cuenta, cifrado en la aplicación. Uno por cuenta; mientras no se confirma
--    con un código, la cuenta sigue sin segundo factor (D102).
-- 2. user_mfa_recovery_codes: códigos de recuperación de un solo uso (solo el
--    hash), para entrar si se pierde el teléfono.
-- 3. auth_tokens: propósito nuevo 'mfa_challenge', el paso entre la contraseña
--    y el código al ingresar (D104).
-- 4. organizations.require_member_mfa: el dueño puede exigirlo a todo el
--    equipo; los clientes del portal nunca están obligados (D103).
-- Las tablas son de la cuenta, no de una organización: solo sn_system.
-- =============================================================================

CREATE TABLE user_mfa_factors (
  id              uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind            text NOT NULL DEFAULT 'totp' CHECK (kind IN ('totp')),
  secret_enc      bytea NOT NULL,
  confirmed_at    timestamptz,
  last_used_step  bigint,                       -- último paso de 30 s aceptado: el mismo código no sirve dos veces
  last_used_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE user_mfa_factors IS 'Fase 2. Segundo factor (app autenticadora) de cada cuenta, con el secreto cifrado. Solo sn_system.';
CREATE UNIQUE INDEX user_mfa_factors_user_uq ON user_mfa_factors (user_id);

CREATE TABLE user_mfa_recovery_codes (
  id          uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash   bytea NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE user_mfa_recovery_codes IS 'Fase 2. Códigos de recuperación del segundo factor, de un solo uso. Solo el hash. Solo sn_system.';
CREATE INDEX user_mfa_recovery_codes_user_idx ON user_mfa_recovery_codes (user_id) WHERE used_at IS NULL;

ALTER TABLE auth_tokens DROP CONSTRAINT auth_tokens_purpose_check;
ALTER TABLE auth_tokens ADD CONSTRAINT auth_tokens_purpose_check
  CHECK (purpose IN ('email_verification','password_reset','invitation','mfa_challenge'));

ALTER TABLE organizations ADD COLUMN require_member_mfa boolean NOT NULL DEFAULT false;

REVOKE ALL ON user_mfa_factors, user_mfa_recovery_codes FROM sn_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON user_mfa_factors, user_mfa_recovery_codes TO sn_system;
