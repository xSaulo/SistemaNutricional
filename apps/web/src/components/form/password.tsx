import { Check, Eye, EyeOff } from 'lucide-react';
import { type InputHTMLAttributes, type Ref, useState } from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/cn';

/** Contraseña con botón para verla (D147). Sirve igual con `register` de React Hook Form. */
export function PasswordInput({ className, ref, ...props }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <Input ref={ref} {...props} type={shown ? 'text' : 'password'} className={cn('pr-11', className)} />
      <button
        type="button"
        aria-label={shown ? 'Ocultar' : 'Mostrar'}
        aria-controls={props.id}
        aria-pressed={shown}
        title={shown ? 'Ocultar lo escrito' : 'Ver lo escrito'}
        onClick={() => setShown((v) => !v)}
        className="absolute inset-y-0 right-1 my-auto grid size-9 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        {shown ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
      </button>
    </div>
  );
}

/** Qué tan fuerte es una contraseña nueva y qué le falta para cumplir lo mínimo (10 caracteres, una letra y un número). */
export function PasswordStrength({ value }: { value: string }) {
  const rules = [
    { ok: value.length >= 10, label: '10 caracteres o más' },
    { ok: /[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(value), label: 'Una letra' },
    { ok: /\d/.test(value), label: 'Un número' },
  ];
  const extra = (value.length >= 14 ? 1 : 0) + (/[^A-Za-z0-9ÁÉÍÓÚáéíóúÑñ]/.test(value) ? 1 : 0) + (/[a-z]/.test(value) && /[A-Z]/.test(value) ? 1 : 0);
  const meets = rules.every((r) => r.ok);
  const score = !value ? 0 : !meets ? 1 : Math.min(4, 2 + extra);
  const label = ['', 'Todavía no alcanza', 'Aceptable', 'Buena', 'Muy buena'][score];
  const tone = score <= 1 ? 'bg-attention' : score === 2 ? 'bg-warning-soft-foreground' : 'bg-primary';
  return (
    <div className="space-y-2" aria-live="polite">
      <div className="flex items-center gap-2">
        <div className="flex flex-1 gap-1" aria-hidden>
          {[1, 2, 3, 4].map((n) => (
            <span key={n} className={cn('h-1.5 flex-1 rounded-full transition-colors duration-300', n <= score ? tone : 'bg-muted')} />
          ))}
        </div>
        {value && <span className="w-32 text-right text-xs font-semibold text-muted-foreground">{label}</span>}
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {rules.map((r) => (
          <li key={r.label} className={cn('flex items-center gap-1 transition-colors', r.ok ? 'text-primary' : 'text-muted-foreground')}>
            <Check aria-hidden className={cn('size-3.5 transition-transform duration-300', r.ok ? 'scale-100' : 'scale-0')} strokeWidth={3} />
            {r.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
