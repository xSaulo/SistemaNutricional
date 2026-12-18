import { describe, expect, it } from 'vitest';
import { formatMoney } from '../src';

describe('Montos', () => {
  it('muestra el monto con su moneda', () => {
    expect(formatMoney(14900, 'CRC')).toMatch(/₡\s?14\s?900/);
    expect(formatMoney(14900, 'CRC')).not.toMatch(/,00/);
    expect(formatMoney(14900.5, 'CRC')).toMatch(/,50/);
    expect(formatMoney(20, 'usd')).toMatch(/20/);
  });
});
