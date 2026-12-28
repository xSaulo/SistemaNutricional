-- =============================================================================
-- Consulta desde la cita y registro de cada consulta (D157)
--
-- El 28 dic Saul pidió iniciar la consulta del mes desde la cita, finalizarla
-- al terminar y que de cada consulta quede su registro y su bitácora.
--
-- * consultations.appointment_id (ya existía, sin llave) apunta a la cita de la
--   que salió. Una cita tiene a lo sumo una consulta.
-- * Las citas pasan a la bitácora (audit_log) como las demás tablas clínicas,
--   para que el registro de la consulta diga si se agendó la siguiente.
-- El registro de la consulta se arma con audit_log entre que empezó y que se
-- finalizó; no lleva tabla propia.
-- =============================================================================

ALTER TABLE consultations
  ADD CONSTRAINT consultations_appointment_fk
  FOREIGN KEY (organization_id, appointment_id) REFERENCES appointments (organization_id, id);

CREATE UNIQUE INDEX consultations_appointment_uq ON consultations (organization_id, appointment_id)
  WHERE appointment_id IS NOT NULL;

COMMENT ON COLUMN consultations.appointment_id IS 'Cita de la que se inició la consulta (D157). Una cita tiene a lo sumo una consulta.';

CREATE TRIGGER appointments_audit AFTER INSERT OR UPDATE OR DELETE ON appointments
  FOR EACH ROW EXECUTE FUNCTION app.audit_row_change();
