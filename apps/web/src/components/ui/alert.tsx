import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export function Alert({ className, tone = 'error', ...props }: HTMLAttributes<HTMLDivElement> & { tone?: 'error' | 'info' | 'warning' }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'animate-enter rounded-2xl border px-4 py-3 text-sm',
        tone === 'error'
          ? 'border-destructive/25 bg-destructive/8 text-destructive'
          : tone === 'warning'
            ? 'border-warning-soft-foreground/20 bg-warning-soft text-warning-soft-foreground'
            : 'border-primary/20 bg-secondary text-secondary-foreground',
        className,
      )}
      {...props}
    />
  );
}
