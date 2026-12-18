import type { Ref, SelectHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

/** Lista desplegable nativa: funciona bien en el celular y con lectores de pantalla. */
export function Select({ className, ref, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { ref?: Ref<HTMLSelectElement> }) {
  return (
    <select
      ref={ref}
      className={cn(
        'flex h-11 w-full rounded-md border border-input bg-card transition-colors hover:border-primary/40 px-3 text-base focus-visible:outline-none focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-primary/15 aria-invalid:border-destructive sm:text-sm',
        className,
      )}
      {...props}
    />
  );
}
