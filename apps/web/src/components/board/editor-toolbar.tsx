import { Check, LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { WEEKDAY_BITS } from '@sn/shared';

/** Barra fija de los editores de tablero: título, estado y guardar. */
export function EditorToolbar({
  title,
  subtitle,
  dirty,
  saving,
  message,
  onSave,
  onClose,
  extra,
}: {
  title: string;
  subtitle?: ReactNode;
  dirty: boolean;
  saving: boolean;
  message: { tone: 'info' | 'error'; text: string } | null;
  onSave: () => void;
  onClose: () => void;
  /** Otro botón junto a Guardar, como «Publicar». */
  extra?: ReactNode;
}) {
  return (
    <div className="sticky top-0 z-30 -mx-1 space-y-2 bg-background/85 px-1 pt-1 pb-3 backdrop-blur-md">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold">{title}</h2>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            {saving ? (
              <>
                <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> Guardando…
              </>
            ) : dirty ? (
              <>
                <span className="size-2 rounded-full bg-warning-soft-foreground motion-safe:animate-pulse" aria-hidden /> Cambios sin guardar
              </>
            ) : message?.tone === 'info' ? (
              <span className="animate-enter flex items-center gap-1.5 text-primary">
                <Check className="size-3.5" aria-hidden /> {message.text}
              </span>
            ) : (
              subtitle
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={onClose}>
            Cerrar
          </Button>
          <Button variant={extra ? 'outline' : 'default'} onClick={onSave} disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar'}
          </Button>
          {extra}
        </div>
      </div>
      {message?.tone === 'error' && <Alert tone="error">{message.text}</Alert>}
    </div>
  );
}

const DAY_NAMES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const DAY_LETTERS = ['L', 'K', 'M', 'J', 'V', 'S', 'D'];

/** Días de la semana como botones que se prenden y apagan. */
export function DaysPicker({ id, value, onChange, compact }: { id: string; value: number; onChange: (v: number) => void; compact?: boolean }) {
  return (
    // `relative`: la leyenda oculta es absoluta y, sin esto, se escapaba del tablero que se desplaza de lado y ensanchaba la página en el celular.
    <fieldset id={id} className="relative flex flex-wrap gap-1">
      <legend className="sr-only">Días</legend>
      {WEEKDAY_BITS.map((bit, i) => {
        const on = (value & bit) !== 0;
        return (
          <button
            key={bit}
            type="button"
            aria-pressed={on}
            aria-label={DAY_NAMES[i]}
            title={DAY_NAMES[i]}
            onClick={() => onChange(on ? value & ~bit : value | bit)}
            className={cn(
              'rounded-md border font-medium transition-colors',
              compact ? 'size-7 text-xs' : 'size-9 text-sm',
              on ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-muted-foreground hover:border-primary/40',
            )}
          >
            {DAY_LETTERS[i]}
          </button>
        );
      })}
    </fieldset>
  );
}

/** Días elegidos en palabras cortas: «L, M, V», «Todos los días» o «Libre». */
export function daysLabel(value: number, none = 'Sin días'): string {
  if ((value & 127) === 127) return 'Todos los días';
  const picked = WEEKDAY_BITS.flatMap((bit, i) => ((value & bit) !== 0 ? [DAY_LETTERS[i]] : []));
  return picked.length ? picked.join(' · ') : none;
}
