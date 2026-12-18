import { describe, expect, it } from 'vitest';
import { formatMoney, reportPaymentSchema } from '../src';

describe('Cobro de mensualidades', () => {
  it('revisa el pago reportado', () => {
    const ok = reportPaymentSchema.safeParse({ method: 'sinpe', reference: ' 123456789 ', paidOn: '2026-12-18', amount: '14900' });
    expect(ok.success && ok.data).toEqual({ method: 'sinpe', reference: '123456789', paidOn: '2026-12-18', amount: 14900 });
    // La tarjeta llega con la pasarela, no se reporta a mano.
    expect(reportPaymentSchema.safeParse({ method: 'card', reference: '123', paidOn: '2026-12-18', amount: 1 }).success).toBe(false);
    expect(reportPaymentSchema.safeParse({ method: 'sinpe', reference: '12', paidOn: '2026-12-18', amount: 1 }).success).toBe(false);
    expect(reportPaymentSchema.safeParse({ method: 'sinpe', reference: '123', paidOn: '18/12/2026', amount: 1 }).success).toBe(false);
    expect(reportPaymentSchema.safeParse({ method: 'sinpe', reference: '123', paidOn: '2026-12-18', amount: 0 }).success).toBe(false);
    expect(reportPaymentSchema.safeParse({ method: 'sinpe', reference: '123', paidOn: '2026-12-18', amount: 10.005 }).success).toBe(false);
  });

  it('muestra el monto con su moneda', () => {
    expect(formatMoney(14900, 'CRC')).toMatch(/₡\s?14\s?900/);
    expect(formatMoney(14900, 'CRC')).not.toMatch(/,00/);
    expect(formatMoney(14900.5, 'CRC')).toMatch(/,50/);
    expect(formatMoney(20, 'usd')).toMatch(/20/);
  });
});
