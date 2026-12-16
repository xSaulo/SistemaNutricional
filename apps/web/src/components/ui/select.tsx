import type { Ref, SelectHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

/** Lista desplegable nativa: funciona bien en el celular y con lectores de pantalla. */
export function Select({ className, ref, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { ref?: Ref<HTMLSelectElement> }) {
  return (
    <select
      ref={ref}
      className={cn(
        'flex h-11 w-full rounded-md border border-input bg-card px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive sm:text-sm',
        className,
      )}
      {...props}
    />
  );
}
