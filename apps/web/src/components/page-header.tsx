import type { ReactNode } from 'react';
import { useShellTitle } from '@/layouts/shell-title';
import { cn } from '@/lib/cn';

/**
 * Título de una pantalla del panel, con acciones a la derecha. En la
 * computadora el encabezado ya muestra el nombre de la sección (D141), así que
 * aquí se oculta a la vista cuando es el mismo, sin dejar de estar para lectores.
 */
export function PageHeader({ title, description, actions, leading }: { title: string; description?: string; actions?: ReactNode; leading?: ReactNode }) {
  const shellTitle = useShellTitle();
  const repeated = !leading && shellTitle === title;
  return (
    <div className={cn('flex flex-wrap items-end justify-between gap-3', repeated && !description && !actions && 'lg:hidden')}>
      <div className="flex min-w-0 items-center gap-4">
        {leading}
        <div className="min-w-0">
          <h1 className={cn('text-2xl font-bold tracking-tight', repeated && 'lg:sr-only')}>{title}</h1>
          {description && <p className="mt-1 text-muted-foreground">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
