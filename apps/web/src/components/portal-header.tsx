import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { BackButton } from '@/components/back-button';
import { cn } from '@/lib/cn';

/**
 * Encabezado de las pantallas del portal que se abren desde el Inicio (D171):
 * «Volver» al Inicio, el mismo ícono y color de su acceso directo, título y
 * para qué sirve. Así Citas, Fotos o Guías se ven de la misma familia que
 * Inicio, Dieta y Entrenamiento.
 */
export function PortalHeader({
  icon: Icon,
  tone,
  title,
  description,
  actions,
}: {
  icon: LucideIcon;
  /** Clases de fondo y color del ícono, las mismas del acceso directo del Inicio. */
  tone: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="space-y-3">
      <BackButton to="/portal" where="al inicio" />
      <div className="flex items-start gap-3">
        <span aria-hidden className={cn('grid size-12 shrink-0 place-items-center rounded-2xl shadow-[0_6px_16px_-10px_rgb(16_24_40/0.35)]', tone)}>
          <Icon className="size-6" strokeWidth={2} />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold leading-tight tracking-tight">{title}</h1>
          {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions}
      </div>
    </div>
  );
}
