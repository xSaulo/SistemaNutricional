import { describe, expect, it } from 'vitest';
import { guidePlainText, learningResourceInputSchema, parseGuide, parseGuideInline } from '../src';

describe('parseGuideInline', () => {
  it('separa la negrita del texto', () => {
    expect(parseGuideInline('Apretá **TARA** y listo')).toEqual([
      { text: 'Apretá ', bold: false },
      { text: 'TARA', bold: true },
      { text: ' y listo', bold: false },
    ]);
  });
  it('deja asteriscos sueltos como texto', () => {
    expect(parseGuideInline('2 * 3')).toEqual([{ text: '2 * 3', bold: false }]);
  });
});

describe('parseGuide', () => {
  const source = [
    '![Balanza](ilustracion:balanza)',
    '',
    'Primera línea',
    'sigue el párrafo.',
    '',
    '## Paso a paso',
    '1. Encendé la balanza.',
    '2. Apretá **TARA**.',
    '',
    '- crudo',
    '- cocido',
    '> Pesá sin hueso',
    '> ni cáscara.',
    '| Medida | Equivale |',
    '|---|---|',
    '| 1 taza | 240 ml |',
    '| 1 cucharada |',
    '### Nota',
  ].join('\n');

  it('reconoce cada bloque', () => {
    const { blocks, problems } = parseGuide(source);
    expect(problems).toEqual([]);
    expect(blocks.map((b) => b.type)).toEqual(['illustration', 'paragraph', 'heading', 'list', 'list', 'tip', 'table', 'heading']);
    expect(blocks[0]).toEqual({ type: 'illustration', key: 'balanza', caption: 'Balanza' });
    expect(blocks[1]).toEqual({ type: 'paragraph', content: [{ text: 'Primera línea sigue el párrafo.', bold: false }] });
    expect(blocks[3]).toMatchObject({ type: 'list', ordered: true });
    expect(blocks[4]).toMatchObject({ type: 'list', ordered: false });
    expect(blocks[5]).toEqual({ type: 'tip', content: [{ text: 'Pesá sin hueso ni cáscara.', bold: false }] });
    const table = blocks[6];
    expect(table?.type === 'table' && table.rows.length).toBe(2);
    // La fila corta se completa hasta el ancho del encabezado.
    expect(table?.type === 'table' && table.rows[1]!.length).toBe(2);
    expect(blocks[7]).toMatchObject({ type: 'heading', level: 3 });
  });

  it('usa el nombre de la ilustración si no trae texto', () => {
    expect(parseGuide('![](ilustracion:vaso)').blocks[0]).toEqual({ type: 'illustration', key: 'vaso', caption: 'Vaso y botella de agua' });
  });

  it('avisa de ilustraciones que no existen o mal escritas', () => {
    const { problems } = parseGuide('Hola\n![x](ilustracion:dragon)\n![x](https://ejemplo.com/a.png)');
    expect(problems).toEqual([
      { line: 2, message: 'No existe la ilustración «dragon».' },
      { line: 3, message: 'La ilustración se escribe así: ![texto](ilustracion:balanza).' },
    ]);
  });

  it('da el texto plano', () => {
    expect(guidePlainText(parseGuide('## Hola\n- **uno**\n- dos').blocks)).toBe('Hola uno dos');
  });
});

describe('learningResourceInputSchema', () => {
  it('rechaza el contenido con problemas', () => {
    const r = learningResourceInputSchema.safeParse({ category: 'general', title: 'X', bodyMd: '![a](ilustracion:nada)' });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toBe('Línea 1: No existe la ilustración «nada».');
  });
  it('acepta lo mínimo', () => {
    const r = learningResourceInputSchema.parse({ category: 'portion_guide', title: ' Tazas ', bodyMd: 'Texto' });
    expect(r).toMatchObject({ title: 'Tazas', summary: null, isPublished: false, sortOrder: 0 });
  });
});
