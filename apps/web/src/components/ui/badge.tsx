import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

const TONES = {
  neutral: 'bg-muted text-muted-foreground',
  primary: 'bg-secondary text-secondary-foreground',
  /** Pendiente o a medio camino (borrador, por confirmar). */
  accent: 'bg-warning-soft text-warning-soft-foreground',
  /** Logro: lima suave. */
  success: 'bg-accent-soft text-accent-soft-foreground',
  attention: 'bg-attention-soft text-attention-soft-foreground',
  warning: 'bg-warning-soft text-warning-soft-foreground',
  danger: 'bg-destructive/10 text-destructive',
} as const;

export function Badge({ className, tone = 'neutral', ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: keyof typeof TONES }) {
  return <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold', TONES[tone], className)} {...props} />;
}
