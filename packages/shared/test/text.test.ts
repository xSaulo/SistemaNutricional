import { describe, expect, it } from 'vitest';
import { formatAppointmentWhen, formatLongDate, metricLabel, sentence } from '../src';

describe('sentence', () => {
  it('agrega el punto final', () => {
    expect(sentence('Vence el 3 de enero')).toBe('Vence el 3 de enero.');
  });

  it('no duplica el punto de «a. m.» o «p. m.»', () => {
    const when = formatAppointmentWhen('2026-12-18T15:00:00Z', 'America/Costa_Rica');
    expect(when.endsWith('.')).toBe(true);
    expect(sentence(`Cita el ${when}`)).not.toMatch(/\.\.$/);
  });
});

describe('formatLongDate', () => {
  it('escribe la fecha de calendario sin correr el día', () => {
    expect(formatLongDate('2027-01-31')).toBe('31 de enero de 2027');
    expect(formatLongDate('2027-01-01T00:00:00Z')).toBe('1 de enero de 2027');
  });
});

describe('metricLabel', () => {
  it('agrega la unidad solo cuando hace falta', () => {
    expect(metricLabel({ name: 'Peso', unit: 'kg' })).toBe('Peso (kg)');
    expect(metricLabel({ name: 'Índice cintura-cadera', unit: '' })).toBe('Índice cintura-cadera');
    expect(metricLabel({ name: 'Grasa visceral (nivel)', unit: 'nivel' })).toBe('Grasa visceral (nivel)');
    expect(metricLabel({ name: 'Grasa corporal (equipo)', unit: '%' })).toBe('Grasa corporal (equipo, %)');
  });
});
