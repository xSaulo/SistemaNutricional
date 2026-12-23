import { Check, Minus, Plus, type LucideIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { cn } from '@/lib/cn';

/**
 * Controles de opción del estilo de formularios (D147). Son radios y casillas
 * de verdad (escondidos a la vista), así que funcionan con teclado y lectores
 * de pantalla; lo que cambia es cómo se ven. Van dentro de `FormField group`.
 */

export type ChoiceOption<T extends string> = { value: T; label: string; icon?: LucideIcon; description?: string; tone?: string };

const hidden = 'peer sr-only';

/** Pastillas para elegir una (o varias con `multiple`). */
export function ChoiceChips<T extends string>({
  name,
  options,
  value,
  onChange,
  invalid,
  className,
}: {
  name: string;
  options: ChoiceOption<T>[];
  value: T | '';
  onChange: (value: T | '') => void;
  invalid?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-wrap gap-2', className)} data-choice-filled={String(value !== '')}>
      {options.map((o) => (
        <Chip key={o.value} type="radio" name={name} option={o} checked={value === o.value} invalid={invalid} onChange={() => onChange(o.value)} />
      ))}
    </div>
  );
}

export function MultiChips<T extends string>({
  name,
  options,
  value,
  onChange,
  className,
}: {
  name: string;
  options: ChoiceOption<T>[];
  value: T[];
  onChange: (value: T[]) => void;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-wrap gap-2', className)} data-choice-filled={String(value.length > 0)}>
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <Chip
            key={o.value}
            type="checkbox"
            name={name}
            option={o}
            checked={on}
            onChange={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
          />
        );
      })}
    </div>
  );
}

function Chip<T extends string>({
  type,
  name,
  option: o,
  checked,
  invalid,
  onChange,
}: {
  type: 'radio' | 'checkbox';
  name: string;
  option: ChoiceOption<T>;
  checked: boolean;
  invalid?: boolean;
  onChange: () => void;
}) {
  const Icon = o.icon;
  return (
    <label className="relative cursor-pointer select-none">
      <input type={type} name={name} value={o.value} checked={checked} onChange={onChange} aria-invalid={invalid || undefined} className={hidden} />
      <span
        className={cn(
          'inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-[background-color,border-color,color,box-shadow,transform] duration-200 active:scale-95',
          'peer-focus-visible:ring-4 peer-focus-visible:ring-primary/20',
          checked ? 'border-primary bg-primary text-primary-foreground shadow-sm' : 'border-input bg-card hover:border-primary/50 hover:bg-secondary/60',
        )}
      >
        {checked ? <Check aria-hidden className="animate-check size-4" /> : Icon ? <Icon aria-hidden className="size-4 text-muted-foreground" /> : null}
        {o.label}
      </span>
    </label>
  );
}

/** Tarjetas con ícono para elegir una opción. */
export function ChoiceTiles<T extends string>({
  name,
  options,
  value,
  onChange,
  invalid,
  columns = 'sm:grid-cols-3',
  size = 'md',
  lead,
}: {
  name: string;
  options: ChoiceOption<T>[];
  value: T | '';
  onChange: (value: T) => void;
  invalid?: boolean;
  columns?: string;
  size?: 'sm' | 'md';
  /** Lo que va a la izquierda en lugar del ícono (por ejemplo, iniciales). */
  lead?: (option: ChoiceOption<T>) => ReactNode;
}) {
  return (
    <div className={cn('grid grid-cols-2 gap-2', columns)} data-choice-filled={String(value !== '')}>
      {options.map((o) => {
        const Icon = o.icon;
        const checked = value === o.value;
        return (
          <label key={o.value} className="relative cursor-pointer select-none">
            <input type="radio" name={name} value={o.value} checked={checked} onChange={() => onChange(o.value)} aria-invalid={invalid || undefined} className={hidden} />
            <span
              className={cn(
                'flex h-full items-center gap-3 rounded-xl border bg-card text-left transition-[background-color,border-color,box-shadow,transform] duration-200 active:scale-[0.98]',
                size === 'sm' ? 'p-2.5' : 'p-3',
                'peer-focus-visible:ring-4 peer-focus-visible:ring-primary/20',
                checked ? 'border-primary bg-secondary shadow-[0_0_0_1px_var(--primary)]' : 'hover:border-primary/40 hover:bg-secondary/40',
              )}
            >
              {lead?.(o)}
              {!lead && Icon && (
                <span className={cn('grid shrink-0 place-items-center rounded-lg transition-transform duration-300', size === 'sm' ? 'size-8' : 'size-10', o.tone ?? 'bg-muted text-muted-foreground', checked && 'scale-105')}>
                  <Icon aria-hidden className={size === 'sm' ? 'size-4' : 'size-5'} />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold leading-tight">{o.label}</span>
                {o.description && <span className="mt-0.5 block text-xs text-muted-foreground">{o.description}</span>}
              </span>
            </span>
            {checked && (
              <span aria-hidden className="animate-check absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground shadow">
                <Check className="size-3" strokeWidth={3} />
              </span>
            )}
          </label>
        );
      })}
    </div>
  );
}

/** Escala de números (por ejemplo, estrés del 1 al 10), del verde al rojo. */
export function ScalePicker({
  name,
  value,
  onChange,
  min = 1,
  max = 10,
  low,
  high,
  invalid,
}: {
  name: string;
  value: string;
  onChange: (value: string) => void;
  min?: number;
  max?: number;
  low?: string;
  high?: string;
  invalid?: boolean;
}) {
  const steps = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  const current = Number(value);
  return (
    <div className="space-y-1.5" data-choice-filled={String(value !== '')}>
      <div className="flex gap-1">
        {steps.map((n) => {
          const p = Math.round(((n - min) / (max - min)) * 200);
          // Del verde al ámbar y del ámbar al rojo, con los colores del tema.
          const tone = p <= 100 ? `color-mix(in srgb, var(--warning-soft-foreground) ${p}%, var(--primary))` : `color-mix(in srgb, var(--attention) ${p - 100}%, var(--warning-soft-foreground))`;
          const on = current === n;
          const lit = value !== '' && n <= current;
          return (
            <label key={n} className="relative min-w-0 flex-1 cursor-pointer">
              <input type="radio" name={name} value={n} checked={on} onChange={() => onChange(String(n))} aria-invalid={invalid || undefined} className={hidden} />
              <span
                style={{ '--tone': tone } as React.CSSProperties}
                className={cn(
                  'grid h-10 place-items-center rounded-md border text-sm font-semibold tabular-nums transition-all duration-200',
                  'peer-focus-visible:ring-4 peer-focus-visible:ring-primary/20',
                  lit ? 'border-transparent bg-[var(--tone)] text-primary-foreground' : 'bg-card text-muted-foreground hover:border-primary/40',
                  on && 'scale-110 shadow-md',
                )}
              >
                {n}
              </span>
            </label>
          );
        })}
      </div>
      {(low || high) && (
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>{low}</span>
          <span>{high}</span>
        </div>
      )}
    </div>
  );
}

/** Número con botones de menos y más. El valor sigue siendo texto, como el resto del formulario. */
export function NumberStepper({
  id,
  value,
  onChange,
  step = 1,
  min = 0,
  max = 999,
  unit,
  invalid,
  decimals = 0,
  start,
  adornment,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  step?: number;
  min?: number;
  max?: number;
  unit?: string;
  invalid?: boolean;
  decimals?: number;
  /** Valor con el que arranca al tocar más o menos si está vacío. */
  start?: number;
  adornment?: ReactNode;
}) {
  const [bump, setBump] = useState(0);
  const n = Number(value.replace(',', '.'));
  const move = (dir: 1 | -1) => {
    const empty = value.trim() === '' || Number.isNaN(n);
    const next = empty && start !== undefined ? start : Math.min(max, Math.max(min, Math.round(((empty ? (dir === 1 ? min - step : min + step) : n) + dir * step) * 100) / 100));
    onChange(String(Number(next.toFixed(decimals))));
    setBump((b) => b + 1);
  };
  const btn = 'grid size-11 shrink-0 place-items-center rounded-md border border-input bg-card text-muted-foreground transition-colors hover:border-primary/50 hover:bg-secondary hover:text-primary active:scale-95 disabled:opacity-40';
  return (
    <div className="flex items-center gap-2">
      <button type="button" className={btn} aria-label="Menos" disabled={value !== '' && n <= min} onClick={() => move(-1)}>
        <Minus className="size-4" aria-hidden />
      </button>
      <div className="relative min-w-0 flex-1">
        <input
          id={id}
          inputMode={decimals ? 'decimal' : 'numeric'}
          value={value}
          placeholder=" "
          data-empty={String(value === '')}
          aria-invalid={invalid || undefined}
          onChange={(e) => onChange(e.target.value)}
          key={bump}
          className={cn(
            'h-11 w-full rounded-md border border-input bg-card px-3 text-center text-base font-semibold tabular-nums transition-[border-color,box-shadow] hover:border-primary/40 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15 aria-invalid:border-destructive',
            bump > 0 && 'animate-bump',
            unit && 'pr-10',
          )}
        />
        {unit && <span className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-sm text-muted-foreground">{unit}</span>}
      </div>
      <button type="button" className={btn} aria-label="Más" disabled={value !== '' && n >= max} onClick={() => move(1)}>
        <Plus className="size-4" aria-hidden />
      </button>
      {adornment}
    </div>
  );
}

/** Interruptor de sí o no, con su texto al lado. Por dentro es una casilla. */
export function SwitchField({ id, label, description, checked, onChange, disabled }: { id: string; label: string; description?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label htmlFor={id} className={cn('flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors', checked ? 'border-primary/40 bg-secondary/50' : 'bg-card hover:bg-muted/40', disabled && 'cursor-not-allowed opacity-60')}>
      <input id={id} type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span
        aria-hidden
        className={cn(
          'relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors duration-200 peer-focus-visible:ring-4 peer-focus-visible:ring-primary/20',
          checked ? 'bg-primary' : 'bg-input',
        )}
      >
        <span className={cn('absolute left-0.5 top-0.5 size-5 rounded-full bg-card shadow transition-transform duration-200', checked && 'translate-x-5')} />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{label}</span>
        {description && <span className="block text-xs text-muted-foreground">{description}</span>}
      </span>
    </label>
  );
}
