import { CircleAlert, CircleCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Label } from './ui/label';

/**
 * Campo con etiqueta y mensaje de error accesible (D147). Muestra un visto
 * verde en cuanto el control tiene algo y no tiene error, y el error entra con
 * un temblor corto. Con `group` es un grupo de opciones (fieldset y legend).
 */
export function FormField({
  id,
  label,
  error,
  children,
  aside,
  hint,
  group,
  className,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
  aside?: ReactNode;
  hint?: ReactNode;
  group?: boolean;
  className?: string;
}) {
  const head = (
    <span className="flex items-center gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <CircleCheck aria-hidden className="field-check size-3.5 text-primary" />
    </span>
  );
  const body = (
    <>
      <div className="field-control">{children}</div>
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && (
        <p key={error} id={`${id}-error`} className="animate-shake flex items-start gap-1.5 text-sm text-destructive">
          <CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {error}
        </p>
      )}
    </>
  );
  if (group) {
    return (
      <fieldset className={cn('field min-w-0 space-y-2', className)} aria-describedby={error ? `${id}-error` : undefined}>
        <div className="flex items-center justify-between">
          <legend id={id} className="float-left">
            {head}
          </legend>
          {aside}
        </div>
        {body}
      </fieldset>
    );
  }
  return (
    <div className={cn('field space-y-1.5', className)}>
      <div className="flex items-center justify-between">
        <Label htmlFor={id}>{head}</Label>
        {aside}
      </div>
      {body}
    </div>
  );
}
