import { describe, expect, it } from 'vitest';
import { brandingInputSchema } from '../src/schemas/branding';
import { clientCreateSchema, clientListQuerySchema } from '../src/schemas/clients';
import { customFieldInputSchema, validateCustomFields } from '../src/schemas/custom-fields';
import { slugSchema, suggestSlug } from '../src/schemas/signup';

describe('dirección de la organización', () => {
  it('sugiere una dirección limpia a partir del nombre', () => {
    expect(suggestSlug('Clínica Nutrición Pérez & Asoc.')).toBe('clinica-nutricion-perez-asoc');
    expect(suggestSlug('  Ñandú Fit  ')).toBe('nandu-fit');
    expect(suggestSlug('a'.repeat(70)).length).toBe(63);
  });

  it('acepta direcciones válidas y rechaza las reservadas o mal formadas', () => {
    expect(slugSchema.safeParse('vida-sana').success).toBe(true);
    expect(slugSchema.parse(' Vida-Sana ')).toBe('vida-sana');
    for (const bad of ['ab', 'admin', 'www', 'api', '-vida', 'vida-', 'vida_sana', 'a'.repeat(64)]) {
      expect(slugSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
});

describe('campos propios', () => {
  const defs = [
    { key: 'objetivo', label: 'Objetivo', fieldType: 'select' as const, options: ['Bajar', 'Subir'], isRequired: true },
    { key: 'horas', label: 'Horas de sueño', fieldType: 'number' as const, options: null, isRequired: false },
    { key: 'inicio', label: 'Inicio', fieldType: 'date' as const, options: null, isRequired: false },
    { key: 'fuma', label: 'Fuma', fieldType: 'boolean' as const, options: null, isRequired: false },
    { key: 'deportes', label: 'Deportes', fieldType: 'multiselect' as const, options: ['Correr', 'Nadar'], isRequired: false },
  ];

  it('limpia los valores, acepta coma decimal y descarta claves sin definición', () => {
    const r = validateCustomFields(defs, { objetivo: 'Bajar', horas: '7,5', fuma: 'false', deportes: ['Nadar', 'Nadar'], otra: 1 });
    expect(r).toEqual({ ok: true, values: { objetivo: 'Bajar', horas: 7.5, fuma: false, deportes: ['Nadar'] } });
  });

  it('reporta errores por campo', () => {
    const r = validateCustomFields(defs, { horas: 'mucho', inicio: '2026-13-40', deportes: ['Volar'] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['deportes', 'horas', 'inicio', 'objetivo']);
  });

  it('en una edición parcial solo revisa lo que viene', () => {
    expect(validateCustomFields(defs, { horas: 8 }, { partial: true })).toEqual({ ok: true, values: { horas: 8 } });
    expect(validateCustomFields(defs, { objetivo: '' }, { partial: true }).ok).toBe(false);
  });

  it('una lista necesita opciones y la clave tiene formato fijo', () => {
    expect(customFieldInputSchema.safeParse({ key: 'tipo', label: 'Tipo', fieldType: 'select' }).success).toBe(false);
    expect(customFieldInputSchema.safeParse({ key: 'Tipo Uno', label: 'Tipo', fieldType: 'text' }).success).toBe(false);
    expect(customFieldInputSchema.safeParse({ key: 'tipo_1', label: 'Tipo', fieldType: 'text' }).success).toBe(true);
  });
});

describe('clientes y marca', () => {
  it('no acepta fechas de nacimiento futuras ni el estado archivado al crear', () => {
    expect(clientCreateSchema.safeParse({ firstName: 'A', lastName: 'B', birthDate: '2999-01-01' }).success).toBe(false);
    expect(clientCreateSchema.safeParse({ firstName: 'A', lastName: 'B', status: 'archived' }).success).toBe(false);
    expect(clientCreateSchema.safeParse({ firstName: 'A', lastName: 'B', birthDate: '1990-02-28' }).success).toBe(true);
  });

  it('la lista trae 25 por página por defecto y como máximo 100', () => {
    expect(clientListQuerySchema.parse({})).toMatchObject({ limit: 25, status: 'current' });
    expect(clientListQuerySchema.safeParse({ limit: '500' }).success).toBe(false);
  });

  it('los colores son hexadecimales y la fuente no admite CSS', () => {
    expect(brandingInputSchema.safeParse({ primaryColor: '#0a7d5b' }).success).toBe(true);
    expect(brandingInputSchema.safeParse({ primaryColor: 'red' }).success).toBe(false);
    expect(brandingInputSchema.safeParse({ fontFamily: 'Inter;}body{x' }).success).toBe(false);
  });
});
