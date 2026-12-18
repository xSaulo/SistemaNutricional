import type { PublicBranding } from '@sn/shared';

/**
 * Los colores y las letras son fijos para todas las organizaciones (tema de la plataforma, D137):
 * viven en index.css. De la marca solo queda el nombre visible y el logo.
 */
export function applyBranding(branding: PublicBranding, name: string): void {
  document.title = branding.displayName ?? name;
}
