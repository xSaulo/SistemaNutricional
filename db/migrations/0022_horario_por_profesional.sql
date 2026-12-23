-- =============================================================================
-- Horario de atención por profesional (D146)
--
-- Cada persona que atiende (nutricionista, entrenador, dueña) dice cuánto dura
-- cada una de sus citas y su hora de almuerzo. Con eso el portal ofrece citas
-- una detrás de otra desde la hora de entrada (de 8 a 9, de 9 a 10…) y no
-- ofrece nada durante el almuerzo. Las horas de cada día siguen en
-- membership_availability.
--
-- Una fila por persona del equipo. Sin fila, todo sigue como antes (D90): el
-- paso de cada ventana y la duración del servicio.
-- =============================================================================

CREATE TABLE membership_booking_settings (
  organization_id      uuid NOT NULL,
  id                   uuid NOT NULL DEFAULT app.uuid_v7(),
  membership_id        uuid NOT NULL,
  appointment_minutes  smallint CHECK (appointment_minutes BETWEEN 10 AND 240),
  lunch_start          time,
  lunch_end            time,
  updated_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, membership_id),
  FOREIGN KEY (organization_id, membership_id) REFERENCES memberships(organization_id, id) ON DELETE CASCADE,
  CHECK ((lunch_start IS NULL) = (lunch_end IS NULL)),
  CHECK (lunch_end > lunch_start)
);
COMMENT ON TABLE membership_booking_settings IS 'Fase 2. Duración de cada cita y hora de almuerzo de cada profesional (horas en la zona de la organización).';

SELECT app.enable_tenant_rls('membership_booking_settings'::regclass);
GRANT SELECT, INSERT, UPDATE, DELETE ON membership_booking_settings TO sn_app, sn_system;
