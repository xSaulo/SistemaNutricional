import { describe, expect, it } from 'vitest';
import {
  consultationInputSchema,
  documentUploadQuerySchema,
  intakeInputSchema,
  maskNationalId,
  nationalIdSchema,
} from '../src/schemas/records';

describe('cédula', () => {
  it('quita espacios, puntos y guiones y pasa a mayúsculas', () => {
    expect(nationalIdSchema.parse(' 1-0234-0567 ')).toBe('102340567');
    expect(nationalIdSchema.parse('ab.123.456')).toBe('AB123456');
  });

  it('vacía queda en null', () => {
    expect(nationalIdSchema.parse('')).toBeNull();
    expect(nationalIdSchema.parse(null)).toBeNull();
  });

  it('rechaza símbolos y largos fuera de rango', () => {
    expect(nationalIdSchema.safeParse('12#45678').success).toBe(false);
    expect(nationalIdSchema.safeParse('123').success).toBe(false);
  });

  it('enmascara todo menos los últimos cuatro', () => {
    expect(maskNationalId('102340567')).toBe('•••••0567');
    expect(maskNationalId('1234')).toBe('1234');
  });
});

describe('objetivos y hábitos', () => {
  it('lo que no viene no se toca y lo vacío se borra', () => {
    const r = intakeInputSchema.parse({ sleepHours: '' });
    expect(r.sleepHours).toBeNull();
    expect(r.stressLevel).toBeUndefined();
    expect('waterIntakeL' in r ? r.waterIntakeL : undefined).toBeUndefined();
  });

  it('acepta coma decimal desde el formulario', () => {
    expect(intakeInputSchema.parse({ waterIntakeL: '2,5' }).waterIntakeL).toBe(2.5);
  });

  it('valida rangos y enteros', () => {
    expect(intakeInputSchema.safeParse({ sleepHours: 30 }).success).toBe(false);
    expect(intakeInputSchema.safeParse({ stressLevel: '5.5' }).success).toBe(false);
    expect(intakeInputSchema.safeParse({ stressLevel: '7' }).success).toBe(true);
  });
});

describe('consultas', () => {
  it('no acepta fechas en el futuro', () => {
    const later = new Date(Date.now() + 3 * 24 * 3600_000).toISOString();
    expect(consultationInputSchema.safeParse({ occurredAt: later }).success).toBe(false);
    expect(consultationInputSchema.safeParse({ occurredAt: new Date().toISOString() }).success).toBe(true);
  });

  it('el tipo por defecto es seguimiento', () => {
    expect(consultationInputSchema.parse({ occurredAt: new Date().toISOString() }).consultationType).toBe('follow_up');
  });
});

describe('documentos', () => {
  it('pide título y valida la fecha', () => {
    expect(documentUploadQuerySchema.safeParse({ title: ' ' }).success).toBe(false);
    expect(documentUploadQuerySchema.safeParse({ title: 'Hemograma', documentDate: '2026-02-30' }).success).toBe(false);
    expect(documentUploadQuerySchema.safeParse({ title: 'Hemograma', documentDate: '2026-02-28' }).success).toBe(true);
    expect(documentUploadQuerySchema.safeParse({ title: 'Hemograma', documentDate: '16/12/2026' }).success).toBe(false);
  });
});
