import { Check } from 'lucide-react';
import { cn } from '@/lib/cn';

/** Anillo de avance del formulario (D146), con el porcentaje en medio. */
export function ProgressRing({ value, className, label = 'Avance del formulario' }: { value: number; className?: string; label?: string }) {
  const v = Math.max(0, Math.min(1, value));
  const r = 18;
  const c = 2 * Math.PI * r;
  const done = v >= 1;
  return (
    <div role="img" aria-label={`${label}: ${Math.round(v * 100)} %`} className={cn('relative grid size-12 shrink-0 place-items-center', className)}>
      <svg viewBox="0 0 44 44" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="22" cy="22" r={r} fill="none" strokeWidth="4" className="stroke-muted" />
        <circle
          cx="22"
          cy="22"
          r={r}
          fill="none"
          strokeWidth="4"
          strokeLinecap="round"
          className="stroke-primary transition-[stroke-dashoffset] duration-700 ease-out"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v)}
        />
      </svg>
      {done ? (
        <span key="done" className="animate-check grid size-7 place-items-center rounded-full bg-primary text-primary-foreground">
          <Check className="size-4" strokeWidth={3} aria-hidden />
        </span>
      ) : (
        <span className="text-xs font-bold tabular-nums text-primary">{Math.round(v * 100)}%</span>
      )}
    </div>
  );
}

/** Cuántos de estos valores ya tienen algo. */
export function filledShare(values: unknown[]) {
  if (!values.length) return 0;
  const filled = values.filter((v) => (Array.isArray(v) ? v.length > 0 : v !== '' && v != null && v !== false)).length;
  return filled / values.length;
}

export const isFilled = (v: unknown) => (Array.isArray(v) ? v.length > 0 : v !== '' && v != null);
