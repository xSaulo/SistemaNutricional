-- =============================================================================
-- Segunda barrera del portal en tablas del equipo (D166)
--
-- Cuando navega un cliente (app.client_id puesto), RLS solo lo dejaba en su
-- organización: las tablas de abajo no tenían la barrera por cliente, así que
-- la base no impedía leer borradores de IA de otros clientes, la bitácora o
-- los interesados. Hoy lo frena la API; esto deja la segunda barrera (regla 3).
-- =============================================================================

-- Tablas que el portal nunca usa: nada para una sesión de cliente.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ai_requests', 'ai_summaries', 'leads', 'routine_editor_settings',
                           'subscriptions', 'subscription_events', 'invoices', 'payments'] LOOP
    EXECUTE format(
      'CREATE POLICY team_only ON %I AS RESTRICTIVE
         USING ((SELECT app.current_client_id()) IS NULL)
         WITH CHECK ((SELECT app.current_client_id()) IS NULL)', t);
  END LOOP;
END $$;

-- Bitácora: el portal escribe filas (con o sin cliente) por los disparadores,
-- pero solo puede leer las de su propio expediente.
CREATE POLICY client_scope_read ON audit_log AS RESTRICTIVE FOR SELECT
  USING ((SELECT app.current_client_id()) IS NULL OR client_id = (SELECT app.current_client_id()));
