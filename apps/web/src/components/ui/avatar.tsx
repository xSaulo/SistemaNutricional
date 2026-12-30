import { cn } from '@/lib/cn';

/** Iniciales de una persona en un círculo, para listas y encabezados. Sin foto: la foto de progreso no se usa como avatar. */
/**
 * Cada persona con su color suave, siempre el mismo para el mismo nombre (D172),
 * para que una lista de clientes no sea un muro verde. Solo colores del tema.
 */
const TONES = [
  'bg-secondary text-secondary-foreground',
  'bg-info-soft text-info-soft-foreground',
  'bg-violet-soft text-violet-soft-foreground',
  'bg-warning-soft text-warning-soft-foreground',
  'bg-accent-soft text-accent-soft-foreground',
  'bg-peach-soft text-peach-soft-foreground',
  'bg-rose-soft text-rose-soft-foreground',
];

function toneFor(name: string): string {
  let h = 0;
  for (const ch of name.trim().toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TONES[h % TONES.length]!;
}

export function Initials({ name, className }: { name: string; className?: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return (
    <span aria-hidden className={cn('inline-flex size-10 shrink-0 items-center justify-center rounded-full font-display font-bold', toneFor(name), className)}>
      {initials}
    </span>
  );
}
