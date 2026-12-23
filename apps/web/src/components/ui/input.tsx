import type { InputHTMLAttributes, Ref } from 'react';
import { cn } from '@/lib/cn';

/**
 * Campo de texto. El marcador vacío y `data-empty` le dicen al formulario si
 * ya tiene algo, para el visto en vivo de `FormField` (D147).
 */
export function Input({ className, ref, placeholder, ...props }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  const controlled = props.value !== undefined;
  return (
    <input
      ref={ref}
      placeholder={placeholder ?? ' '}
      data-empty={controlled ? String(props.value === '' || props.value == null) : undefined}
      className={cn(
        'flex h-11 w-full rounded-md border border-input bg-card transition-[color,border-color,box-shadow] duration-150 hover:border-primary/40 px-3 text-base placeholder:text-muted-foreground focus-visible:outline-none focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-primary/15 aria-invalid:border-destructive sm:text-sm',
        className,
      )}
      {...props}
    />
  );
}
