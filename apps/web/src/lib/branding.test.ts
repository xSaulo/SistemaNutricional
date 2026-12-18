import { describe, expect, it } from 'vitest';
import { applyBranding } from './branding';

describe('marca de la organización', () => {
  it('usa el nombre visible como título y no toca los colores del tema (D137)', () => {
    const doc = { title: '', documentElement: { style: { setProperty: () => { throw new Error('no debe fijar colores'); } } } };
    globalThis.document = doc as unknown as Document;
    applyBranding({ displayName: 'Vida Sana', logoUrl: null }, 'Clínica');
    expect(doc.title).toBe('Vida Sana');
    applyBranding({ displayName: null, logoUrl: null }, 'Clínica');
    expect(doc.title).toBe('Clínica');
  });
});
