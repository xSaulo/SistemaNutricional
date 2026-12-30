import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/**
 * Lo que se ve cuando una lista está vacía (D138, D171): una pequeña escena
 * con el ícono sobre un círculo verde suave, tres puntos de color y una hoja
 * que flota despacio, el título y qué hacer. `compact` es la versión para
 * dentro de una tarjeta (sin borde y más baja).
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
  compact = false,
}: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        'animate-pop flex flex-col items-center text-center',
        compact ? 'gap-2 rounded-xl bg-muted/50 px-4 py-6' : 'gap-3 rounded-xl border border-dashed bg-card/60 px-6 py-10',
        className,
      )}
    >
      <EmptyArt icon={Icon} small={compact} />
      <p className={cn('font-display font-bold', compact ? 'text-base' : 'text-lg')}>{title}</p>
      {description && <p className="max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action}
    </div>
  );
}

function EmptyArt({ icon: Icon, small }: { icon: LucideIcon; small: boolean }) {
  return (
    <div aria-hidden className={cn('relative grid place-items-center', small ? 'size-20' : 'size-28')}>
      <span className="absolute inset-1 rounded-full bg-gradient-to-br from-secondary to-accent-soft" />
      <span className="absolute left-0 top-3 size-3 rounded-full bg-info-soft ring-2 ring-card" />
      <span className="absolute bottom-2 right-0 size-4 rounded-full bg-violet-soft ring-2 ring-card" />
      <span className="absolute right-3 top-0 size-2 rounded-full bg-accent ring-2 ring-card" />
      <span
        className={cn(
          'empty-float relative grid place-items-center rounded-2xl bg-card text-primary shadow-[0_8px_20px_-10px_rgb(var(--primary-rgb)/0.55)] ring-1 ring-primary/10',
          small ? 'size-11' : 'size-14',
        )}
      >
        <Icon className={small ? 'size-5' : 'size-7'} />
        {/* Hojita del brote, la marca del diseño. */}
        <svg viewBox="0 0 16 16" className="absolute -right-2 -top-2 size-5 text-accent drop-shadow-sm">
          <path d="M3 13C3 7 7 3 13 3c0 6-4 10-10 10Z" fill="currentColor" />
          <path d="M3 13 9 7" stroke="var(--card)" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      </span>
    </div>
  );
}
