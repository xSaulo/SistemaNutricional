import type { ReactNode } from 'react';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/cn';

/**
 * Panel de datos (D141): una tarjeta blanca que junta la barra de filtros arriba y la lista o
 * tabla debajo, como en las listas del panel.
 */
export function DataPanel({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <section aria-label={label} className={cn('overflow-hidden rounded-xl border bg-card shadow-sm', className)}>
      {children}
    </section>
  );
}

/** Barra de arriba del panel: búsqueda, filtros y acciones en una fila (en el celular, apilados). */
export function PanelToolbar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex flex-col gap-3 border-b p-3 sm:flex-row sm:flex-wrap sm:items-center sm:p-4', className)}>{children}</div>;
}

/** Campo de búsqueda con lupa, del alto de los filtros. */
export function SearchField({
  value,
  onChange,
  placeholder,
  label,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
  className?: string;
}) {
  return (
    <div className={cn('relative min-w-0 sm:min-w-64 sm:flex-1', className)}>
      <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" placeholder={placeholder} aria-label={label} className="h-10 pl-9" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

/** Encabezado de columnas de una tabla hecha con grid. `cols` son las clases de columnas de la fila. */
export function PanelColumns({ cols, children, className }: { cols: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('hidden gap-4 border-b bg-muted/50 px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground md:grid', cols, className)}>
      {children}
    </div>
  );
}

/** Pie del panel: contador y «Cargar más». */
export function PanelFooter({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex items-center justify-between gap-3 border-t bg-muted/30 px-4 py-3 text-sm text-muted-foreground', className)}>{children}</div>;
}
