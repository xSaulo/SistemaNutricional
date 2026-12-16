-- =============================================================================
-- Migración 0002 · Contadores de uso y límites del plan
--
-- organization_usage lleva cuántos profesionales y clientes activos tiene cada
-- organización. Lo mantienen disparadores (no el código), así ningún camino
-- se lo salta. El mismo disparador revisa el límite del plan actual dentro de
-- la transacción: la fila del contador queda bloqueada, de modo que dos altas
-- simultáneas no pueden pasarse del límite.
--
-- El rol sn_app no puede escribir organization_usage; las funciones corren con
-- los permisos de su dueño (SECURITY DEFINER) y solo tocan la fila de la
-- organización de la fila que cambió.
-- =============================================================================

-- Límite numérico del plan actual de la organización; NULL = sin límite.
CREATE OR REPLACE FUNCTION app.plan_limit(p_org uuid, p_key text) RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, app AS $$
  SELECT (p.limits ->> p_key)::int
    FROM subscriptions s
    JOIN plans p ON p.id = s.plan_id
   WHERE s.organization_id = p_org
     AND s.status IN ('trialing','active','past_due','suspended')
   LIMIT 1
$$;

-- Suma p_delta al contador y, si crece, verifica el límite. Lanza
-- 'plan_limit' (SQLSTATE P0001) con el nombre del límite en DETAIL.
CREATE OR REPLACE FUNCTION app.bump_usage(p_org uuid, p_counter text, p_limit_key text, p_delta int)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app AS $$
DECLARE
  v_new int;
  v_limit int;
BEGIN
  IF p_delta = 0 THEN
    RETURN;
  END IF;
  INSERT INTO organization_usage (organization_id) VALUES (p_org) ON CONFLICT (organization_id) DO NOTHING;
  EXECUTE format(
    'UPDATE organization_usage SET %1$I = greatest(%1$I + $1, 0), updated_at = now() WHERE organization_id = $2 RETURNING %1$I',
    p_counter)
  INTO v_new USING p_delta, p_org;
  IF p_delta > 0 THEN
    v_limit := app.plan_limit(p_org, p_limit_key);
    IF v_limit IS NOT NULL AND v_new > v_limit THEN
      RAISE EXCEPTION 'plan_limit' USING ERRCODE = 'P0001', DETAIL = p_limit_key, HINT = v_limit::text;
    END IF;
  END IF;
END $$;

-- Profesionales: toda membresía invitada o activa ocupa un lugar.
CREATE OR REPLACE FUNCTION app.track_membership_usage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app AS $$
DECLARE
  v_old int := CASE WHEN TG_OP <> 'INSERT' AND OLD.status <> 'disabled' THEN 1 ELSE 0 END;
  v_new int := CASE WHEN TG_OP <> 'DELETE' AND NEW.status <> 'disabled' THEN 1 ELSE 0 END;
BEGIN
  PERFORM app.bump_usage(COALESCE(NEW.organization_id, OLD.organization_id), 'professionals', 'max_professionals', v_new - v_old);
  RETURN NULL;
END $$;

-- Clientes activos: prospecto, activo o en pausa, sin archivar.
CREATE OR REPLACE FUNCTION app.track_client_usage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app AS $$
DECLARE
  v_old int := CASE WHEN TG_OP <> 'INSERT' AND OLD.archived_at IS NULL AND OLD.status IN ('prospect','active','paused') THEN 1 ELSE 0 END;
  v_new int := CASE WHEN TG_OP <> 'DELETE' AND NEW.archived_at IS NULL AND NEW.status IN ('prospect','active','paused') THEN 1 ELSE 0 END;
BEGIN
  PERFORM app.bump_usage(COALESCE(NEW.organization_id, OLD.organization_id), 'active_clients', 'max_active_clients', v_new - v_old);
  RETURN NULL;
END $$;

CREATE TRIGGER memberships_usage AFTER INSERT OR UPDATE OF status OR DELETE ON memberships
  FOR EACH ROW EXECUTE FUNCTION app.track_membership_usage();
CREATE TRIGGER clients_usage AFTER INSERT OR UPDATE OF status, archived_at OR DELETE ON clients
  FOR EACH ROW EXECUTE FUNCTION app.track_client_usage();

REVOKE EXECUTE ON FUNCTION app.bump_usage(uuid, text, text, int) FROM PUBLIC, sn_app, sn_system;
REVOKE EXECUTE ON FUNCTION app.plan_limit(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.plan_limit(uuid, text) TO sn_app, sn_system;
GRANT EXECUTE ON FUNCTION app.track_membership_usage(), app.track_client_usage() TO sn_app, sn_system;

-- Pone al día los contadores de las organizaciones que ya existen.
UPDATE organization_usage u SET
  professionals = (SELECT count(*) FROM memberships m WHERE m.organization_id = u.organization_id AND m.status <> 'disabled'),
  active_clients = (SELECT count(*) FROM clients c WHERE c.organization_id = u.organization_id
                      AND c.archived_at IS NULL AND c.status IN ('prospect','active','paused')),
  updated_at = now();

-- Invitaciones por organización: buscar la vigente de una persona en una organización.
CREATE INDEX auth_tokens_org_user_idx ON auth_tokens (organization_id, user_id, purpose) WHERE used_at IS NULL;

-- Lista de clientes en orden alfabético español (Á junto a A, Ñ después de N) sin depender
-- de la configuración regional de la base. La paginación por cursor usa la misma intercalación.
DROP INDEX clients_list_idx;
CREATE INDEX clients_list_idx ON clients (organization_id, last_name COLLATE "es-x-icu", first_name COLLATE "es-x-icu", id);

-- Búsqueda de clientes: el texto de búsqueda incluye también el número de expediente y el
-- correo, así una sola condición usa el índice de trigramas (con OR aparte se recorría la tabla).
DROP INDEX clients_search_idx;
ALTER TABLE clients DROP COLUMN search_text;
ALTER TABLE clients ADD COLUMN search_text text GENERATED ALWAYS AS
  (app.normalize_text(first_name || ' ' || last_name || ' ' || code || ' ' || coalesce(email::text, ''))) STORED;
CREATE INDEX clients_search_idx ON clients USING gin (organization_id, search_text gin_trgm_ops);
