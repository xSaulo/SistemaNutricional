import type { PublicBranding } from '@sn/shared';

/** Luminancia relativa de un color #RRGGBB (WCAG 2.1). */
export function relativeLuminance(hex: string): number {
  const value = hex.replace('#', '');
  const channels = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Razón de contraste entre dos colores (1 a 21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Texto blanco o casi negro, el que se lea mejor sobre el color de fondo. */
export function readableForeground(background: string): '#ffffff' | '#14201b' {
  return contrastRatio(background, '#ffffff') >= contrastRatio(background, '#14201b') ? '#ffffff' : '#14201b';
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Variables CSS que fija la marca de la organización. Colores inválidos se ignoran. */
export function brandingVariables(branding: PublicBranding): Record<string, string> {
  const vars: Record<string, string> = {};
  const pairs: Array<[string | null, string]> = [
    [branding.primaryColor, 'primary'],
    [branding.secondaryColor, 'secondary'],
    [branding.accentColor, 'accent'],
  ];
  for (const [color, name] of pairs) {
    if (color && HEX.test(color)) {
      vars[`--${name}`] = color;
      vars[`--${name}-foreground`] = readableForeground(color);
    }
  }
  if (branding.fontFamily) {
    // La fuente de la marca reemplaza las dos del tema: la del texto y la de los títulos.
    vars['--font-brand'] = `'${branding.fontFamily.replace(/[^\p{L}\p{N} -]/gu, '').trim()}', ui-sans-serif, system-ui, sans-serif`;
    vars['--font-heading'] = vars['--font-brand'];
  }
  return vars;
}

const BRAND_VARIABLES = ['primary', 'secondary', 'accent'].flatMap((n) => [`--${n}`, `--${n}-foreground`]).concat('--font-brand', '--font-heading');

export function applyBranding(branding: PublicBranding, name: string): void {
  const root = document.documentElement;
  const vars = brandingVariables(branding);
  // Lo que la organización ya no define vuelve al tema base de index.css.
  for (const key of BRAND_VARIABLES) if (!(key in vars)) root.style.removeProperty(key);
  for (const [key, value] of Object.entries(vars)) root.style.setProperty(key, value);
  document.title = branding.displayName ?? name;
  const primary = branding.primaryColor;
  if (primary && HEX.test(primary)) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', primary);
}
