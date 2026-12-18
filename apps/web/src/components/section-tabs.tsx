import { cn } from '@/lib/cn';

/** Clases de una pestaña de sección en píldora (D141), la activa en verde suave. Igual que las secciones de la ficha. */
export function sectionTabClass(active: boolean) {
  return cn(
    'inline-flex min-h-10 items-center whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    active ? 'bg-secondary text-secondary-foreground ring-1 ring-primary/30' : 'bg-card text-muted-foreground ring-1 ring-border hover:text-foreground hover:ring-primary/40',
  );
}

/** Contenedor de las pestañas: se desliza de lado en el celular. */
export const SECTION_TABS_CLASS = '-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible';
