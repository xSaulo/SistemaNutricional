-- =============================================================================
-- Sin prueba gratis ni cobro dentro del sistema (D139)
--
-- El proveedor consigue cada clínica y se la monta; los planes y el cobro se
-- llevan fuera del sistema. Por eso:
--   * Una organización nueva queda activa, sin fecha de fin de prueba.
--   * Las que estaban en prueba, morosas o suspendidas por falta de pago
--     vuelven a activas. Una suspensión del proveedor por otro motivo se queda.
--   * Las suscripciones vigentes se cancelan: sin suscripción no hay plan y,
--     sin plan, app.plan_limit no pone límites (salvo el tope de IA de
--     AI_MONTHLY_LIMIT en la API).
--   * Las facturas abiertas o vencidas se anulan para que nada quede debiendo.
--   * El permiso billing.manage sale de los roles.
--
-- No se borra ninguna tabla: plans, subscriptions, subscription_events,
-- invoices y payments quedan con lo que tenían, sin uso en la API.
-- =============================================================================

ALTER TABLE organizations ALTER COLUMN status SET DEFAULT 'active';

UPDATE organizations
   SET status = 'active', trial_ends_at = NULL, updated_at = now()
 WHERE status IN ('trial', 'past_due');

UPDATE organizations
   SET status = 'active', suspended_at = NULL, suspension_reason = NULL, trial_ends_at = NULL, updated_at = now()
 WHERE status = 'suspended' AND suspension_reason = 'non_payment';

UPDATE organizations SET trial_ends_at = NULL WHERE trial_ends_at IS NOT NULL;

UPDATE subscriptions
   SET status = 'cancelled', cancelled_at = now(), next_plan_id = NULL, updated_at = now(),
       notes = concat_ws(' ', notes, 'Cancelada al retirar la prueba y el cobro del sistema (D139).')
 WHERE status IN ('trialing', 'active', 'past_due', 'suspended');

UPDATE invoices SET status = 'void', voided_at = now() WHERE status IN ('open', 'overdue');

DELETE FROM role_permissions WHERE permission = 'billing.manage';

-- La prueba gratis ya no se ofrece.
UPDATE plans SET is_active = false, is_public = false WHERE code = 'trial';

COMMENT ON TABLE subscriptions IS 'Fase 1. Sin uso desde D139: el sistema no tiene prueba ni cobro y una organización sin suscripción no tiene límites de plan. Se conserva la historia.';
COMMENT ON TABLE invoices IS 'Fase 3. Sin uso desde D139 (el cobro se lleva fuera del sistema). Se conserva la historia.';
COMMENT ON TABLE payments IS 'Fase 3. Sin uso desde D139 (el cobro se lleva fuera del sistema). Se conserva la historia.';
COMMENT ON COLUMN organizations.trial_ends_at IS 'Sin uso desde D139: no hay prueba gratis.';
