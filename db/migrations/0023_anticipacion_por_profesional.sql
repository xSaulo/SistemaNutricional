-- =============================================================================
-- Anticipación mínima por profesional (D150)
--
-- Antes el portal pedía siempre 2 horas de anticipación (D89), así que por la
-- tarde el día de hoy quedaba sin espacios aunque faltaran citas. Ahora se
-- ofrece todo espacio que aún no empieza, y cada profesional puede pedir más
-- anticipación en su horario. NULL = sin anticipación.
-- =============================================================================

ALTER TABLE membership_booking_settings
  ADD COLUMN min_notice_minutes smallint CHECK (min_notice_minutes BETWEEN 0 AND 10080);
