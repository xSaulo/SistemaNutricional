import { CircleHelp, type LucideIcon, PencilLine, TriangleAlert } from 'lucide-react';
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/cn';

/**
 * Ventanas emergentes propias (D159): reemplazan `window.confirm` y
 * `window.prompt`, que el navegador dibuja con su propio aspecto y la
 * dirección del sitio encima. Se piden desde cualquier lado con
 * `confirmDialog(...)` o `promptDialog(...)` (o con `useConfirm()` en un
 * componente) y devuelven una promesa con la respuesta. `ConfirmHost`, montado
 * en `main.tsx`, las dibuja con `<dialog>`: el foco queda adentro, Esc o tocar
 * fuera cancela y queda encima de cualquier hoja abierta. En el celular sale
 * desde abajo con los botones a lo ancho.
 */
export type ConfirmOptions = {
  /** La pregunta: «¿Finalizar la consulta?». */
  title: string;
  /** Lo que pasa si se acepta. */
  description?: ReactNode;
  /** Texto del botón que acepta («Aceptar» si no se da): mejor un verbo, como «Finalizar consulta». */
  confirmLabel?: string;
  cancelLabel?: string;
  /** `danger` pinta el botón de rojo y deja el foco en «Cancelar». */
  tone?: 'default' | 'danger';
  icon?: LucideIcon;
};

export type PromptOptions = ConfirmOptions & {
  /** Nombre del campo de texto. */
  label: string;
  defaultValue?: string;
};

type Request =
  | { id: number; kind: 'confirm'; options: ConfirmOptions; resolve: (v: boolean) => void }
  | { id: number; kind: 'prompt'; options: PromptOptions; resolve: (v: string | null) => void };

let current: Request | null = null;
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Si ya había una ventana abierta, se da por cancelada. */
function cancelCurrent() {
  if (!current) return;
  const r = current;
  current = null;
  if (r.kind === 'confirm') r.resolve(false);
  else r.resolve(null);
}

/** Pregunta y espera: `true` si acepta, `false` si cancela. */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  cancelCurrent();
  return new Promise((resolve) => {
    current = { id: ++seq, kind: 'confirm', options, resolve };
    emit();
  });
}

/** Pide un texto: lo escrito (sin espacios a los lados) o `null` si cancela. */
export function promptDialog(options: PromptOptions): Promise<string | null> {
  cancelCurrent();
  return new Promise((resolve) => {
    current = { id: ++seq, kind: 'prompt', options, resolve };
    emit();
  });
}

/** Las dos ventanas, para usar dentro de un componente. */
export function useConfirm() {
  return { confirm: confirmDialog, prompt: promptDialog };
}

function finish(id: number, value: boolean | string | null) {
  if (!current || current.id !== id) return;
  const r = current;
  current = null;
  emit();
  if (r.kind === 'confirm') r.resolve(value === true);
  else r.resolve(typeof value === 'string' ? value : null);
}

export function ConfirmHost() {
  const req = useSyncExternalStore(subscribe, () => current);
  if (!req) return null;
  return <ConfirmWindow key={req.id} req={req} />;
}

function ConfirmWindow({ req }: { req: Request }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const fieldId = useId();
  const { options } = req;
  const danger = options.tone === 'danger';
  const isPrompt = req.kind === 'prompt';
  const [text, setText] = useState(isPrompt ? (req.options.defaultValue ?? '') : '');
  const Icon = options.icon ?? (danger ? TriangleAlert : isPrompt ? PencilLine : CircleHelp);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    // `showModal` pone el foco en lo primero que encuentra: se pasa a lo que corresponde.
    d?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
      if (d?.open) d.close();
    };
  }, []);

  const cancel = () => finish(req.id, isPrompt ? null : false);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (isPrompt) {
      const value = text.trim();
      if (value) finish(req.id, value);
    } else finish(req.id, true);
  }

  return (
    <dialog
      ref={ref}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={options.description ? descId : undefined}
      className="sheet-dialog m-0 h-full max-h-none w-full max-w-none overflow-hidden bg-transparent p-0"
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
    >
      <div
        className="flex h-full w-full items-end justify-center p-0 sm:items-center sm:p-4"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) cancel();
        }}
      >
        <form
          onSubmit={submit}
          className="confirm-window w-full rounded-t-3xl border bg-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-card-foreground shadow-[0_24px_60px_-12px_rgb(16_24_40/0.35)] sm:max-w-md sm:rounded-2xl sm:p-6"
        >
          <div className="flex items-start gap-4">
            <span
              aria-hidden
              className={cn(
                'grid size-11 shrink-0 place-items-center rounded-full',
                danger ? 'bg-attention-soft text-attention-soft-foreground' : 'bg-secondary text-primary',
              )}
            >
              <Icon className="size-5" />
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <h2 id={titleId} className="text-lg font-semibold leading-snug">
                {options.title}
              </h2>
              {options.description && (
                <div id={descId} className="mt-1.5 text-sm text-muted-foreground">
                  {options.description}
                </div>
              )}
            </div>
          </div>
          {isPrompt && (
            <div className="mt-5 grid gap-1.5">
              <label htmlFor={fieldId} className="text-sm font-medium">
                {req.options.label}
              </label>
              <Input
                id={fieldId}
                value={text}
                data-autofocus
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setText(e.target.value)}
              />
            </div>
          )}
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" className="w-full sm:w-auto" data-autofocus={danger && !isPrompt ? '' : undefined} onClick={cancel}>
              {options.cancelLabel ?? 'Cancelar'}
            </Button>
            <Button
              type="submit"
              variant={danger ? 'destructive' : 'default'}
              className="w-full sm:w-auto"
              data-autofocus={!danger && !isPrompt ? '' : undefined}
              disabled={isPrompt && !text.trim()}
            >
              {options.confirmLabel ?? 'Aceptar'}
            </Button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
