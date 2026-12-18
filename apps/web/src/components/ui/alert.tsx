import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export function Alert({ className, tone = 'error', ...props }: HTMLAttributes<HTMLDivElement> & { tone?: 'error' | 'info' }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'rounded-xl border px-4 py-3 text-sm',
        tone === 'error' ? 'border-destructive/25 bg-destructive/8 text-destructive' : 'border-primary/20 bg-secondary text-secondary-foreground',
        className,
      )}
      {...props}
    />
  );
}
