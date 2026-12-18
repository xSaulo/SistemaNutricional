import { cn } from '@/lib/cn';

/** Iniciales de una persona en un círculo, para listas y encabezados. Sin foto: la foto de progreso no se usa como avatar. */
export function Initials({ name, className }: { name: string; className?: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return (
    <span aria-hidden className={cn('inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary font-display font-extrabold text-secondary-foreground', className)}>
      {initials}
    </span>
  );
}
