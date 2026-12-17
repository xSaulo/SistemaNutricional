import { describe, expect, it } from 'vitest';
import { addBusinessDays, dataRequestCreateSchema, dataRequestUpdateSchema } from '../src';

describe('addBusinessDays', () => {
  it('salta sábados y domingos', () => {
    // 2026-12-17 es jueves: 5 hábiles = jueves 24.
    expect(addBusinessDays('2026-12-17', 5)).toBe('2026-12-24');
    // Viernes + 1 hábil = lunes.
    expect(addBusinessDays('2026-12-18', 1)).toBe('2026-12-21');
    // Recibida en sábado: cuenta desde el lunes.
    expect(addBusinessDays('2026-12-19', 5)).toBe('2026-12-25');
    expect(addBusinessDays('2026-12-17', 0)).toBe('2026-12-17');
  });
});

describe('solicitudes', () => {
  it('la rectificación pide qué corregir', () => {
    expect(dataRequestCreateSchema.safeParse({ requestType: 'rectification' }).success).toBe(false);
    expect(dataRequestCreateSchema.safeParse({ requestType: 'rectification', details: 'Mi apellido es Mora' }).success).toBe(true);
    expect(dataRequestCreateSchema.parse({ requestType: 'access', details: '  ' }).details).toBeNull();
  });
  it('resolver o rechazar pide una nota', () => {
    expect(dataRequestUpdateSchema.safeParse({ status: 'resolved' }).success).toBe(false);
    expect(dataRequestUpdateSchema.safeParse({ status: 'in_progress' }).success).toBe(true);
    expect(dataRequestUpdateSchema.safeParse({ status: 'rejected', resolutionNotes: 'No hay datos' }).success).toBe(true);
  });
});
