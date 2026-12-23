import type { Ref, TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export function Textarea({ className, ref, placeholder, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) {
  return (
    <textarea
      ref={ref}
      placeholder={placeholder ?? ' '}
      className={cn(
        'flex min-h-24 w-full rounded-md border border-input bg-card transition-colors hover:border-primary/40 px-3 py-2 text-base placeholder:text-muted-foreground focus-visible:outline-none focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-primary/15 aria-invalid:border-destructive sm:text-sm',
        className,
      )}
      {...props}
    />
  );
}
