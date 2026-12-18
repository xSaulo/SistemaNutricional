import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/** Lo que se ve cuando una lista está vacía (D138): ícono en violeta suave, título y qué hacer. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('animate-pop flex flex-col items-center gap-3 rounded-xl border border-dashed bg-card/60 px-6 py-10 text-center', className)}>
      <div className="grid size-14 place-items-center rounded-2xl bg-secondary text-primary">
        <Icon className="size-7" aria-hidden />
      </div>
      <p className="font-display text-lg font-bold">{title}</p>
      {description && <p className="max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action}
    </div>
  );
}
