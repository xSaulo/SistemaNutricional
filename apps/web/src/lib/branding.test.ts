import { describe, expect, it } from 'vitest';
import { brandingVariables, contrastRatio, readableForeground } from './branding';

describe('marca de la organización', () => {
  it('calcula la razón de contraste de WCAG', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(contrastRatio('#777777', '#777777')).toBe(1);
  });

  it('elige el texto que mejor se lee sobre cada color', () => {
    expect(readableForeground('#0f766e')).toBe('#ffffff');
    expect(readableForeground('#fde047')).toBe('#14201b');
  });

  it('solo aplica colores válidos y limpia el nombre de la fuente', () => {
    const vars = brandingVariables({
      displayName: null,
      logoUrl: null,
      primaryColor: '#1d4ed8',
      secondaryColor: 'red; background:url(x)',
      accentColor: null,
      fontFamily: "Inter'; color: red",
    });
    expect(vars['--primary']).toBe('#1d4ed8');
    expect(vars['--primary-foreground']).toBe('#ffffff');
    expect(vars['--secondary']).toBeUndefined();
    expect(vars['--font-brand']).toBe("'Inter color red', ui-sans-serif, system-ui, sans-serif");
    expect(vars['--font-heading']).toBe(vars['--font-brand']);
  });
});
