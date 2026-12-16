import type { ReactNode } from 'react';
import { Label } from './ui/label';

/** Campo con etiqueta y mensaje de error accesible. */
export function FormField({ id, label, error, children, aside }: { id: string; label: string; error?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label htmlFor={id}>{label}</Label>
        {aside}
      </div>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
