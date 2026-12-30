-- =============================================================================
-- Bloqueo del ingreso por cuenta y dirección (D170)
--
-- Antes, 5 intentos fallidos desde cualquier lugar bloqueaban la cuenta 15 min:
-- con solo saber el correo de una nutricionista, cualquiera podía dejarla fuera
-- una y otra vez. Ahora los fallos se cuentan por cuenta y dirección (IP): quien
-- se equivoca queda fuera desde su dirección, y la persona entra desde la suya.
-- El bloqueo de toda la cuenta queda para un ataque desde muchas direcciones
-- (users.failed_login_count, con un tope más alto que pone la API).
-- =============================================================================

CREATE TABLE login_failures (
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip           text NOT NULL,
  failures     smallint NOT NULL DEFAULT 0,
  locked_until timestamptz,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, ip)
);
COMMENT ON TABLE login_failures IS 'Intentos de ingreso fallidos por cuenta y dirección (D170). Solo sn_system.';
CREATE INDEX login_failures_updated_idx ON login_failures (updated_at);

REVOKE ALL ON login_failures FROM sn_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON login_failures TO sn_system;
