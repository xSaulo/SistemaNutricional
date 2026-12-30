import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

const TONES = {
  neutral: 'bg-muted text-muted-foreground',
  primary: 'bg-secondary text-secondary-foreground',
  /** Pendiente o a medio camino (borrador, por confirmar). */
  accent: 'bg-warning-soft text-warning-soft-foreground',
  /** Logro: verde suave. */
  success: 'bg-accent-soft text-accent-soft-foreground',
  attention: 'bg-attention-soft text-attention-soft-foreground',
  warning: 'bg-warning-soft text-warning-soft-foreground',
  danger: 'bg-destructive/10 text-destructive',
  info: 'bg-info-soft text-info-soft-foreground',
  violet: 'bg-violet-soft text-violet-soft-foreground',
  peach: 'bg-peach-soft text-peach-soft-foreground',
  rose: 'bg-rose-soft text-rose-soft-foreground',
} as const;

export function Badge({ className, tone = 'neutral', ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: keyof typeof TONES }) {
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium', TONES[tone], className)} {...props} />;
}
