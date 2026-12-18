import { cn } from '@/lib/cn';

/** Filtros en píldoras (D138): la elegida va en tinta. Se elige una sola. */
export function FilterPills<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('-mx-1 flex gap-2 overflow-x-auto px-1 pb-1', className)}>
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn(
            'min-h-10 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            value === v ? 'border-primary/30 bg-secondary text-secondary-foreground' : 'bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
