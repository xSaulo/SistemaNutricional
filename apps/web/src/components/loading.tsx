import { cn } from '@/lib/cn';

/**
 * Mientras algo carga (D143): unas líneas grises que brillan en lugar del
 * texto «Cargando…», que igual queda para los lectores de pantalla.
 */
export function Loading({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div role="status" className={cn('space-y-2.5', className)}>
      <span className="sr-only">Cargando…</span>
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} aria-hidden className={cn('skeleton h-4 rounded-md', i === 0 ? 'w-2/5' : i % 2 ? 'w-full' : 'w-4/5')} />
      ))}
    </div>
  );
}
