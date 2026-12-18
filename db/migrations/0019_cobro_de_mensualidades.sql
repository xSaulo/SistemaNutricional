-- =============================================================================
-- Fase 3 · Cobro de mensualidades (D129 a D134)
--
-- invoices: una factura por período de la suscripción. La primera se crea
-- cuando el dueño elige un plan; las siguientes las crea el trabajador unos
-- días antes de que termine el período. Lleva el plan que cobra: la
-- suscripción cambia de plan solo cuando esa factura queda pagada.
--
-- payments: pagos de una factura. El dueño reporta un pago (SINPE Móvil o
-- transferencia, con la referencia) y el proveedor lo confirma o lo rechaza.
-- Cuando haya pasarela, ella misma dejará el pago confirmado. Un pago no se
-- borra.
--
-- Las tablas de cobro solo las escribe el rol sn_system (el módulo de la
-- plataforma y el trabajador). La única excepción es que el dueño, con el rol
-- sn_app, puede reportar un pago: las columnas de revisión no le pertenecen.
-- =============================================================================

ALTER TABLE subscriptions ADD COLUMN next_plan_id uuid REFERENCES plans(id);
COMMENT ON COLUMN subscriptions.next_plan_id IS 'Plan que cobra la próxima renovación cuando el dueño cambia de plan (D131).';

-- Consecutivo de facturas de la plataforma (SN-2026-000001). Es uno solo para
-- todas las organizaciones porque la factura la emite el proveedor.
CREATE SEQUENCE invoice_number_seq;
GRANT USAGE ON SEQUENCE invoice_number_seq TO sn_system;

CREATE TABLE invoices (
  organization_id  uuid NOT NULL REFERENCES organizations(id),
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  subscription_id  uuid NOT NULL,
  plan_id          uuid NOT NULL REFERENCES plans(id),
  number           text NOT NULL UNIQUE,
  period_start     date NOT NULL,
  period_end       date NOT NULL CHECK (period_end >= period_start),
  amount           numeric(12,2) NOT NULL CHECK (amount >= 0),
  currency         char(3) NOT NULL,
  status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open','paid','overdue','void')),
  due_date         date NOT NULL,
  issued_at        timestamptz NOT NULL DEFAULT now(),
  paid_at          timestamptz,
  voided_at        timestamptz,
  external_ref     text,                          -- comprobante electrónico de Hacienda o referencia de la pasarela
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, subscription_id) REFERENCES subscriptions(organization_id, id),
  CHECK (status <> 'paid' OR paid_at IS NOT NULL),
  CHECK (status <> 'void' OR voided_at IS NOT NULL)
);
COMMENT ON TABLE invoices IS 'Fase 3. Cobros de la mensualidad a la organización. La suscripción toma el plan de la factura al quedar pagada.';
-- El trabajador busca las que vencen y las que llevan días vencidas sin recorrer las pagadas.
CREATE INDEX invoices_due_idx ON invoices (due_date) WHERE status IN ('open','overdue');
-- Lista del dueño: las más recientes primero.
CREATE INDEX invoices_org_idx ON invoices (organization_id, period_start DESC, id DESC);
-- Una sola factura vigente por período: la renovación no se crea dos veces.
CREATE UNIQUE INDEX invoices_one_per_period_uq ON invoices (organization_id, subscription_id, period_start)
  WHERE status <> 'void';

SELECT app.enable_tenant_rls('invoices');
GRANT SELECT ON invoices TO sn_app;
GRANT SELECT, INSERT, UPDATE ON invoices TO sn_system;

CREATE TABLE payments (
  organization_id   uuid NOT NULL,
  id                uuid NOT NULL DEFAULT app.uuid_v7(),
  invoice_id        uuid NOT NULL,
  amount            numeric(12,2) NOT NULL CHECK (amount > 0),
  currency          char(3) NOT NULL,
  method            text NOT NULL CHECK (method IN ('sinpe','bank_transfer','card','cash','other')),
  gateway           text NOT NULL DEFAULT 'manual',
  paid_on           date NOT NULL,
  reference         text NOT NULL CHECK (char_length(reference) BETWEEN 1 AND 120),
  status            text NOT NULL DEFAULT 'reported' CHECK (status IN ('reported','confirmed','rejected')),
  reported_by       uuid REFERENCES users(id),
  reviewed_at       timestamptz,
  rejection_reason  text CHECK (char_length(rejection_reason) <= 300),
  created_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, invoice_id) REFERENCES invoices(organization_id, id),
  CHECK (status = 'reported' OR reviewed_at IS NOT NULL),
  CHECK (status <> 'rejected' OR rejection_reason IS NOT NULL)
);
COMMENT ON TABLE payments IS 'Fase 3. Pagos de las facturas: reportados por el dueño (SINPE, transferencia) y confirmados por el proveedor, o confirmados por la pasarela.';
CREATE INDEX payments_invoice_idx ON payments (organization_id, invoice_id, created_at);
-- Lista del proveedor: pagos por revisar, del más viejo al más nuevo.
CREATE INDEX payments_reported_idx ON payments (created_at) WHERE status = 'reported';

CREATE TRIGGER payments_audit AFTER INSERT OR UPDATE OR DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION app.audit_row_change();
CREATE TRIGGER invoices_audit AFTER INSERT OR UPDATE OR DELETE ON invoices
  FOR EACH ROW EXECUTE FUNCTION app.audit_row_change();

SELECT app.enable_tenant_rls('payments');
GRANT SELECT ON payments TO sn_app;
-- El dueño reporta un pago; el estado, la revisión y la pasarela quedan fuera de su alcance.
GRANT INSERT (organization_id, invoice_id, amount, currency, method, paid_on, reference, reported_by) ON payments TO sn_app;
GRANT SELECT, INSERT, UPDATE ON payments TO sn_system;

-- -----------------------------------------------------------------------------
-- Permiso
-- -----------------------------------------------------------------------------

INSERT INTO role_permissions (organization_id, role_id, permission)
SELECT r.organization_id, r.id, 'billing.manage'
  FROM roles r
 WHERE r.key = 'owner'
ON CONFLICT DO NOTHING;
