-- =============================================================================
-- Migración 0003 · Bitácora de los valores de medición
--
-- measurement_values no tiene columna id (su llave es sesión + métrica), así
-- que la función general de bitácora no sirve. Esta registra cada cambio con
-- la sesión como entidad y el código de la métrica en "changes".
--
-- Al crear una sesión, sus valores entran en la misma transacción que la
-- sesión, cuyo alta ya queda en la bitácora; esos no se repiten. Sí se
-- registran los valores que se agregan, corrigen o quitan después.
-- =============================================================================

CREATE OR REPLACE FUNCTION app.audit_measurement_value() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_row measurement_values;
  v_code text;
  v_changes jsonb;
BEGIN
  v_row := COALESCE(NEW, OLD);

  IF TG_OP = 'INSERT' AND EXISTS (
    SELECT 1 FROM measurement_sessions s
     WHERE s.organization_id = NEW.organization_id AND s.id = NEW.session_id AND s.created_at = now()
  ) THEN
    RETURN NEW;  -- valor de una sesión recién creada en esta transacción
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.value IS NOT DISTINCT FROM OLD.value AND NEW.formula_code IS NOT DISTINCT FROM OLD.formula_code THEN
    RETURN NEW;  -- solo se copiaron fecha o cliente desde la sesión
  END IF;

  SELECT code INTO v_code FROM metric_definitions WHERE id = v_row.metric_id;
  v_changes := jsonb_build_object(
    COALESCE(v_code, v_row.metric_id::text),
    jsonb_build_array(
      CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.value END,
      CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE NEW.value END));

  INSERT INTO audit_log (organization_id, actor_user_id, actor_type, action, entity_type, entity_id, client_id, changes)
  VALUES (
    v_row.organization_id,
    app.current_user_id(),
    CASE WHEN app.current_client_id() IS NOT NULL THEN 'client' ELSE 'user' END,
    lower(TG_OP),
    'measurement_values',
    v_row.session_id,
    v_row.client_id,
    v_changes);
  RETURN v_row;
END $$;

CREATE TRIGGER measurement_values_audit AFTER INSERT OR UPDATE OR DELETE ON measurement_values
  FOR EACH ROW EXECUTE FUNCTION app.audit_measurement_value();
