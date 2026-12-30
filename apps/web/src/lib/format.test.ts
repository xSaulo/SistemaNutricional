import { describe, expect, it } from 'vitest';
import { formatWhenNear, formatWhenShort } from './format';

describe('formatWhenNear', () => {
  const now = new Date(2026, 11, 30, 14, 0); // miércoles 30 dic, 2:00 p. m.
  const at = (d: number, h: number, m = 0, month = 11, y = 2026) => new Date(y, month, d, h, m).toISOString();

  it('dice hoy, mañana o el día de la semana', () => {
    expect(formatWhenNear(at(30, 17), now)).toMatch(/^Hoy, 5:00\sp\.\s?m\.$/);
    expect(formatWhenNear(at(31, 9, 30), now)).toMatch(/^Mañana, 9:30\sa\.\s?m\.$/);
    expect(formatWhenNear(at(2, 7, 0, 0, 2027), now)).toMatch(/^Sábado 2, 7:00/);
  });

  it('más adelante da la fecha, con el año solo si es otro', () => {
    expect(formatWhenNear(at(15, 8, 0, 0, 2027), now)).toMatch(/2027/);
    expect(formatWhenNear(at(31, 8, 0, 11, 2026), new Date(2026, 11, 1))).toMatch(/^31 dic, 8:00/);
    expect(formatWhenNear(null)).toBe('');
  });
});

describe('formatWhenShort', () => {
  const now = new Date(2026, 11, 30, 14, 0);
  it('da la hora hoy, «Ayer», el día de la semana o la fecha', () => {
    expect(formatWhenShort(new Date(2026, 11, 30, 9, 5).toISOString(), now)).toMatch(/^9:05\sa\.\s?m\.$/);
    expect(formatWhenShort(new Date(2026, 11, 29, 20, 0).toISOString(), now)).toBe('Ayer');
    expect(formatWhenShort(new Date(2026, 11, 26, 20, 0).toISOString(), now)).toBe('Sábado');
    expect(formatWhenShort(new Date(2026, 11, 16, 8, 0).toISOString(), now)).toMatch(/^16 dic\.?$/);
    expect(formatWhenShort(new Date(2025, 4, 2).toISOString(), now)).toMatch(/2025/);
  });
});
