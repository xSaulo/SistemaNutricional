import { describe, expect, it } from 'vitest';
import { aiProgressRequestSchema, aiSummaryUpdateSchema, parseAiText } from '../src';

describe('parseAiText', () => {
  it('separa títulos, viñetas y párrafos y quita las negritas', () => {
    const blocks = parseAiText('## Resumen\nEl peso **bajó** en el período.\nSigue estable.\n\n## Lo que va bien\n- Registró casi todo.\n* Entrenó 3 veces.\n1. Tomó agua.\nCierre.');
    expect(blocks).toEqual([
      { type: 'heading', text: 'Resumen' },
      { type: 'paragraph', text: 'El peso bajó en el período. Sigue estable.' },
      { type: 'heading', text: 'Lo que va bien' },
      { type: 'list', items: ['Registró casi todo.', 'Entrenó 3 veces.', 'Tomó agua.'] },
      { type: 'paragraph', text: 'Cierre.' },
    ]);
  });

  it('no interpreta HTML: queda como texto', () => {
    expect(parseAiText('<script>alert(1)</script>')).toEqual([{ type: 'paragraph', text: '<script>alert(1)</script>' }]);
  });

  it('texto vacío no da bloques', () => {
    expect(parseAiText('\n\n')).toEqual([]);
  });
});

describe('pedidos a la IA', () => {
  it('solo acepta períodos de 30, 60 o 90 días', () => {
    expect(aiProgressRequestSchema.parse({})).toEqual({ days: 30 });
    expect(aiProgressRequestSchema.parse({ days: '90' })).toEqual({ days: 90 });
    expect(aiProgressRequestSchema.safeParse({ days: 45 }).success).toBe(false);
  });

  it('el borrador corregido no puede quedar vacío', () => {
    expect(aiSummaryUpdateSchema.safeParse({ contentMd: '   ' }).success).toBe(false);
    expect(aiSummaryUpdateSchema.parse({ contentMd: ' Hola ' })).toEqual({ contentMd: 'Hola' });
  });
});
