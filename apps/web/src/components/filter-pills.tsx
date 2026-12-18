import { cn } from '@/lib/cn';

/**
 * Filtro de una sola opción como control segmentado (D141): fondo gris claro y la opción elegida
 * en blanco con sombra suave. Se desliza de lado en el celular.
 */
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
    <div className={cn('max-w-full overflow-x-auto', className)}>
      <div role="radiogroup" aria-label={label} className="inline-flex gap-1 rounded-lg bg-muted p-1">
        {options.map(([v, text]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={value === v}
            onClick={() => onChange(v)}
            className={cn(
              'min-h-9 shrink-0 whitespace-nowrap rounded-md px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              value === v ? 'bg-card text-primary shadow-sm ring-1 ring-border' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
