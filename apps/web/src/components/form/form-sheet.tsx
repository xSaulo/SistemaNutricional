import { ArrowLeft, ArrowRight, Check, LoaderCircle, type LucideIcon, X } from 'lucide-react';
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { ProgressRing } from './progress';

/**
 * Hoja de formulario (D147): se abre encima de la pantalla, a la derecha en la
 * computadora y desde abajo en el celular, con su encabezado, su avance y los
 * botones siempre a la vista. Con `steps` el formulario va por pasos: cada paso
 * se marca listo con un brinco y, al guardar con errores, vuelve al primer paso
 * que tiene uno. Usa `<dialog>`, así que Esc cierra y el foco queda adentro.
 */
export type SheetStep = {
  key: string;
  title: string;
  icon?: LucideIcon;
  /** El paso tiene lo que se espera (para el visto). */
  done: boolean;
  /** Algún campo del paso tiene error. */
  hasError?: boolean;
  content: ReactNode;
};

type FrameProps = {
  onClose?: () => void;
  onSubmit: (e: FormEvent) => void;
  icon?: LucideIcon;
  tone?: string;
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  /** De 0 a 1: cuánto del formulario está lleno. */
  progress?: number;
  steps?: SheetStep[];
  children?: ReactNode;
  pending?: boolean;
  error?: string | null;
  submitLabel?: string;
  /** Guardar no se puede todavía (sin que esté guardando). */
  submitDisabled?: boolean;
  /** Ícono del botón de guardar (un visto si no se da). */
  submitIcon?: LucideIcon;
  /** Texto del botón para salir sin guardar («Cancelar» si no se da). */
  cancelLabel?: string;
  wide?: boolean;
  extraActions?: ReactNode;
  /** Otro botón de guardar junto al principal, en el último paso (va antes que él). */
  altSubmit?: ReactNode;
};

export function FormSheet(props: FrameProps & { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="sheet-title"
      className="sheet-dialog m-0 h-full max-h-none w-full max-w-none overflow-hidden bg-transparent p-0"
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
    >
      <div
        className="flex h-full w-full items-end justify-center md:items-stretch md:justify-end"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) props.onClose();
        }}
      >
        <FormFrame {...props} layout="sheet" />
      </div>
    </dialog>
  );
}

/** El mismo formulario guiado, dentro de la página (por ejemplo, para crear un cliente). */
export function FormPage(props: FrameProps) {
  return <FormFrame {...props} layout="page" />;
}

function FormFrame({
  layout,
  onClose,
  onSubmit,
  icon: Icon,
  tone = 'bg-secondary text-primary',
  eyebrow,
  title,
  description,
  progress,
  steps,
  children,
  pending,
  error,
  submitLabel = 'Guardar',
  submitDisabled,
  submitIcon: SubmitIcon = Check,
  cancelLabel = 'Cancelar',
  wide,
  extraActions,
  altSubmit,
}: FrameProps & { layout: 'sheet' | 'page' }) {
  const ref = useRef<HTMLFormElement>(null);
  const [index, setIndex] = useState(0);
  const [dir, setDir] = useState<'next' | 'back'>('next');
  const last = !steps || index === steps.length - 1;
  const errorFlags = steps?.map((s) => (s.hasError ? '1' : '0')).join('') ?? '';

  const sheet = layout === 'sheet';

  // Al guardar con errores, ir al primer paso que tiene uno.
  useEffect(() => {
    if (!steps) return;
    const first = steps.findIndex((s) => s.hasError);
    if (first >= 0 && first !== index) go(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [errorFlags]);

  function go(i: number) {
    setDir(i > index ? 'next' : 'back');
    setIndex(i);
    if (sheet) ref.current?.querySelector('[data-sheet-body]')?.scrollTo({ top: 0 });
    else ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
    if (steps && !last && submitter?.dataset.save === undefined) {
      e.preventDefault();
      go(index + 1);
      return;
    }
    onSubmit(e);
  }

  const doneCount = steps?.filter((s) => s.done).length ?? 0;
  const ring = progress ?? (steps ? doneCount / steps.length : undefined);
  const step = steps?.[index];

  return (
        <form
          ref={ref}
          noValidate
          onSubmit={submit}
          className={cn(
            sheet
              ? 'sheet-panel flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-card text-card-foreground shadow-2xl md:h-full md:max-h-none md:rounded-l-3xl md:rounded-tr-none'
              : 'animate-enter scroll-mt-24 rounded-2xl border bg-card text-card-foreground shadow-sm',
            sheet && (wide ? 'md:max-w-2xl' : 'md:max-w-xl'),
          )}
        >
          <header className={cn('relative shrink-0 bg-linear-to-br from-accent-soft via-info-soft/50 to-violet-soft/40 px-5 pb-4 sm:px-6', sheet ? 'pt-3 md:pt-6' : 'rounded-t-2xl pt-5')}>
            {sheet && <span aria-hidden className="mx-auto mb-3 block h-1.5 w-10 rounded-full bg-input md:hidden" />}
            <div className="flex items-start gap-3 sm:gap-4">
              {Icon && (
                <span className={cn('animate-pop grid size-12 shrink-0 place-items-center rounded-2xl shadow-sm', tone)}>
                  <Icon aria-hidden className="size-6" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                {eyebrow && <p className="text-xs font-semibold uppercase tracking-wider text-primary">{eyebrow}</p>}
                <h2 id={sheet ? 'sheet-title' : undefined} className="text-xl font-bold leading-tight">
                  {title}
                </h2>
                {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
              </div>
              {ring !== undefined && <ProgressRing value={ring} />}
              {onClose && sheet && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar"
                className="-mr-2 -mt-1 grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="size-5" aria-hidden />
              </button>
              )}
            </div>
            {steps && <StepRail steps={steps} index={index} onGo={go} />}
          </header>

          <div data-sheet-body className={cn('border-t px-5 py-5 sm:px-6', sheet && 'min-h-0 flex-1 overflow-y-auto')}>
            {error && <Alert className="mb-4">{error}</Alert>}
            {step ? (
              <div key={step.key} className={cn('space-y-5', dir === 'next' ? 'step-next' : 'step-back')}>
                <h3 className="flex items-center gap-2 text-base font-semibold">
                  <span className="text-muted-foreground">
                    Paso {index + 1} de {steps!.length}
                  </span>
                  <span aria-hidden className="text-input">
                    ·
                  </span>
                  {step.title}
                </h3>
                {step.content}
              </div>
            ) : (
              <div className="stagger space-y-5">{children}</div>
            )}
          </div>

          <footer
            className={cn(
              'flex shrink-0 items-center gap-2 border-t bg-card px-5 py-3 sm:px-6',
              sheet ? 'pb-[max(0.75rem,env(safe-area-inset-bottom))]' : cn('rounded-b-2xl', steps && 'sticky bottom-0 z-10'),
            )}
          >
            {steps && index > 0 ? (
              <Button type="button" variant="ghost" className="px-3" onClick={() => go(index - 1)}>
                <ArrowLeft className="size-4" aria-hidden />
                Atrás
              </Button>
            ) : (
              onClose && (
                <Button type="button" variant="ghost" className="px-3" onClick={onClose}>
                  {cancelLabel}
                </Button>
              )
            )}
            {extraActions}
            <div className="ml-auto flex gap-2">
              {!last && (
                <>
                  {/* El primero es el que usa Enter: avanza de paso. */}
                  <Button type="submit" data-next className="order-2">
                    Siguiente
                    <ArrowRight className="size-4" aria-hidden />
                  </Button>
                  <Button type="submit" variant="outline" data-save disabled={pending || submitDisabled} className="order-1">
                    {pending ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : null}
                    <span className="sm:hidden">Guardar</span>
                    <span className="hidden sm:inline">Guardar ahora</span>
                  </Button>
                </>
              )}
              {last && (
                <>
                  {/* data-final: se guardó desde el final, no a medio camino. */}
                  <Button type="submit" data-save data-final disabled={pending || submitDisabled} className="order-2 min-w-28">
                    {pending ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <SubmitIcon className="size-4" aria-hidden />}
                    {pending ? 'Guardando…' : submitLabel}
                  </Button>
                  {altSubmit}
                </>
              )}
            </div>
          </footer>
        </form>
  );
}

function StepRail({ steps, index, onGo }: { steps: SheetStep[]; index: number; onGo: (i: number) => void }) {
  return (
    <ol className="-mx-1 mt-4 flex items-center gap-1 overflow-x-auto px-1 pb-1">
      {steps.map((s, i) => {
        const current = i === index;
        const Icon = s.icon;
        return (
          <li key={s.key} className={cn('flex items-center gap-1', i < steps.length - 1 && 'flex-1')}>
            <button
              type="button"
              onClick={() => onGo(i)}
              aria-current={current ? 'step' : undefined}
              aria-label={`Paso ${i + 1}: ${s.title}${s.done ? ', listo' : ''}${s.hasError ? ', con errores' : ''}`}
              className={cn(
                'group flex shrink-0 items-center gap-2 rounded-full py-1 pl-1 pr-1 transition-colors',
                current ? 'bg-card pr-3 shadow-sm ring-1 ring-border' : 'hover:bg-card/70',
              )}
            >
              <span
                key={s.done ? 'd' : 'n'}
                className={cn(
                  'relative grid size-8 place-items-center rounded-full text-xs font-bold transition-colors',
                  s.hasError
                    ? 'bg-destructive text-destructive-foreground'
                    : s.done
                      ? 'animate-check animate-ring bg-primary text-primary-foreground'
                      : current
                        ? 'bg-secondary text-primary ring-2 ring-primary'
                        : 'bg-muted text-muted-foreground',
                )}
              >
                {s.done && !s.hasError ? <Check className="size-4" strokeWidth={3} aria-hidden /> : Icon ? <Icon className="size-4" aria-hidden /> : i + 1}
              </span>
              {current && <span className="animate-pop whitespace-nowrap text-sm font-semibold">{s.title}</span>}
            </button>
            {i < steps.length - 1 && (
              <span aria-hidden className="h-0.5 min-w-3 flex-1 overflow-hidden rounded-full bg-muted">
                <span className={cn('block h-full bg-primary transition-[width] duration-500', s.done ? 'w-full' : 'w-0')} />
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Grupo de campos dentro de una hoja, con su título y su ícono, sin otra caja alrededor. */
export function FormBlock({ title, icon: Icon, description, children, className }: { title?: string; icon?: LucideIcon; description?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('space-y-3', className)}>
      {title && (
        <div className="flex items-center gap-2">
          {Icon && (
            <span className="grid size-7 place-items-center rounded-lg bg-secondary text-primary">
              <Icon aria-hidden className="size-4" />
            </span>
          )}
          <div>
            <h3 className="text-sm font-semibold">{title}</h3>
            {description && <p className="text-xs text-muted-foreground">{description}</p>}
          </div>
        </div>
      )}
      {children}
    </section>
  );
}
