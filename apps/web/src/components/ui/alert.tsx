import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export function Alert({ className, tone = 'error', ...props }: HTMLAttributes<HTMLDivElement> & { tone?: 'error' | 'info' }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'rounded-md border px-3 py-2 text-sm',
        tone === 'error' ? 'border-destructive/30 bg-destructive/10 text-destructive' : 'border-primary/30 bg-primary/10 text-foreground',
        className,
      )}
      {...props}
    />
  );
}
