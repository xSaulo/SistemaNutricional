import { type ClientOnboarding, ONBOARDING_STEPS, type OnboardingState, type OnboardingStep } from '@sn/shared';
import { ArrowRight, Check, ChevronDown, Flag, PartyPopper, Stethoscope } from 'lucide-react';
import type { VisitCard } from '@/features/appointments/current-appointment';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { formatDate, formatDateTime } from '@/lib/format';
import { STATE_LOOK, STEP_LOOK, StepTrack } from './look';
import { Sprout } from './sprout';

export type GuideActions = {
  /** Lleva a la pestaña del paso. */
  goTo: (section: string) => void;
  /** Invitar al portal desde la guía (si se puede). */
  invite?: { run: () => void; pending: boolean };
  /** Abrir la edición del cliente (para agregarle correo). */
  edit?: () => void;
  /** Hay una consulta en curso: al completar los pasos se finaliza desde aquí (D157). */
  finish?: { run: () => void; pending: boolean };
};

const COLUMNS: OnboardingState[] = ['todo', 'doing', 'done'];

/**
 * Guía de arranque del cliente (D144): lo que falta para dejar su plan en
 * marcha, como un tablero de tres columnas (por hacer, en curso, listo), con el
 * paso que sigue destacado y un botón que lleva a cada uno.
 */
export function OnboardingGuide({
  onboarding,
  firstName,
  actions,
  visit,
}: {
  onboarding: ClientOnboarding;
  firstName: string;
  actions: GuideActions;
  /** La consulta de hoy (D161): por hacer con su cita, en curso o lista. */
  visit?: VisitCard | null;
}) {
  const { steps, done, total, next, complete } = onboarding;
  // En el celular los pasos empiezan plegados: arriba ya está el que sigue, con su botón.
  const [open, setOpen] = useState(() => !complete && (typeof window === 'undefined' || window.matchMedia('(min-width: 768px)').matches));
  const nextStep = steps.find((s) => s.key === next) ?? null;
  const required = steps.filter((s) => !s.optional);
  const position = required.findIndex((s) => s.key === next) + 1;

  return (
    <section aria-label="Arranque del plan" className="animate-enter overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="flex flex-col gap-5 bg-gradient-to-br from-secondary via-card to-card p-5 sm:p-6 lg:flex-row lg:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-4 sm:gap-5">
          <Sprout done={done} total={total} className="size-20 shrink-0 sm:size-24" />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">Arranque del plan</p>
            <h2 className="text-xl font-bold leading-tight sm:text-2xl">
              {complete ? `El plan de ${firstName} está en marcha` : done === 0 ? `Empecemos con ${firstName}` : `Paso ${position} de ${total}`}
            </h2>
            <p className="text-sm text-muted-foreground">
              {complete
                ? 'Todos los pasos obligatorios están listos.'
                : `${done} de ${total} pasos listos. Seguí en orden y en pocos pasos queda su plan en marcha.`}
            </p>
            <StepTrack states={required.map((s) => s.state)} className="max-w-md" />
          </div>
        </div>
        {complete && actions.finish ? (
          <FinishCard finish={actions.finish} />
        ) : (
          nextStep && <NextCard step={nextStep} actions={actions} complete={complete} />
        )}
        {!nextStep && complete && !actions.finish && (
          <div className="flex items-center gap-3 rounded-xl bg-accent-soft p-4 text-accent-soft-foreground lg:w-80">
            <PartyPopper aria-hidden className="size-8 shrink-0" />
            <p className="text-sm font-medium">Todo listo, incluso lo opcional. Ahora toca darle seguimiento.</p>
          </div>
        )}
      </div>

      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 border-t px-5 py-3 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground sm:px-6"
      >
        <span>{open ? 'Ocultar los pasos' : `Ver los ${steps.length} pasos`}</span>
        <ChevronDown aria-hidden className={cn('size-4 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="grid gap-4 border-t bg-muted/30 p-4 sm:p-6 md:grid-cols-3">
          {COLUMNS.map((state) => {
            const items = steps.filter((s) => s.state === state);
            const look = STATE_LOOK[state];
            const here = visit?.state === state ? visit : null;
            return (
              <section key={state} aria-label={look.label} className={cn('flex flex-col rounded-2xl border bg-muted/60 p-2', state === 'doing' && 'order-first md:order-none')}>
                <header className="flex items-center gap-2 px-2 pb-2 pt-1">
                  <look.icon aria-hidden className={cn('size-4', look.head)} />
                  <h3 className={cn('text-sm font-semibold', look.head)}>{look.label}</h3>
                  <span className="ml-auto rounded-full bg-card px-2 py-0.5 text-xs font-semibold text-muted-foreground ring-1 ring-border">{items.length + (here ? 1 : 0)}</span>
                </header>
                <ul className="stagger flex flex-1 flex-col gap-2">
                  {here && (
                    <li>
                      <VisitCardView visit={here} />
                    </li>
                  )}
                  {items.map((s) => (
                    <li key={s.key}>
                      <StepCard step={s} number={s.optional ? null : required.indexOf(s) + 1} isNext={s.key === next} actions={actions} />
                    </li>
                  ))}
                  {items.length === 0 && !here && (
                    <li className="flex min-h-20 items-center justify-center rounded-xl border border-dashed border-input px-3 text-center text-xs text-muted-foreground">
                      {state === 'done' ? 'Lo que termines aparece aquí.' : state === 'doing' ? 'Nada a medio camino.' : 'No queda nada por hacer.'}
                    </li>
                  )}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** Los pasos están listos y la consulta sigue abierta: finalizarla deja su registro (D157). */
function FinishCard({ finish }: { finish: NonNullable<GuideActions['finish']> }) {
  return (
    <div className="animate-pop relative rounded-2xl border border-primary/30 bg-card p-4 shadow-sm ring-4 ring-secondary lg:w-96">
      <span className="absolute -top-2.5 left-4 rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">Último paso</span>
      <div className="flex items-start gap-3 pt-1">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-soft-foreground">
          <PartyPopper aria-hidden className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-tight">Finalizar la consulta</p>
          <p className="mt-0.5 text-sm text-muted-foreground">Los pasos están listos. Al finalizarla queda su registro con todo lo que se hizo.</p>
        </div>
      </div>
      <Button className="mt-3 w-full" disabled={finish.pending} onClick={finish.run}>
        <Flag aria-hidden className="size-4" />
        {finish.pending ? 'Finalizando…' : 'Finalizar consulta'}
      </Button>
    </div>
  );
}

/** La consulta de hoy en el tablero (D161): su cita, la consulta en curso o la ya finalizada. */
function VisitCardView({ visit }: { visit: VisitCard }) {
  const done = visit.state === 'done';
  return (
    <article
      aria-label={visit.title}
      className={cn(
        'rounded-xl border bg-card p-3 shadow-[0_1px_2px_rgb(16_24_40/0.04)] transition-shadow hover:shadow-md',
        !done && 'border-primary/40 ring-2 ring-primary/20',
      )}
    >
      <div className="flex items-start gap-3">
        <span className={cn('relative flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary', done && 'opacity-80')}>
          <Stethoscope aria-hidden className="size-5" />
          {done && (
            <span className="absolute -bottom-1 -right-1 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-card">
              <Check aria-hidden className="size-3" strokeWidth={3} />
            </span>
          )}
        </span>
        <div className="min-w-0 flex-1">
          <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">{done ? 'Hoy' : visit.state === 'doing' ? 'Ahora' : 'Hoy'}</span>
          <p className={cn('font-semibold leading-tight', done && 'text-muted-foreground')}>{visit.title}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{visit.note}</p>
        </div>
      </div>
      {visit.primary &&
        (done ? (
          <button type="button" onClick={visit.primary.run} className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
            {visit.primary.label}
            <ArrowRight aria-hidden className="size-3" />
          </button>
        ) : (
          <div className="mt-2.5 grid gap-2">
            <Button size="sm" className="w-full" onClick={visit.primary.run}>
              {visit.state === 'todo' && <Stethoscope aria-hidden className="size-4" />}
              {visit.primary.label}
            </Button>
            {visit.secondary && (
              <Button size="sm" variant="outline" className="w-full" disabled={visit.secondary.pending} onClick={visit.secondary.run}>
                <Flag aria-hidden className="size-4" />
                {visit.secondary.pending ? 'Finalizando…' : visit.secondary.label}
              </Button>
            )}
          </div>
        ))}
    </article>
  );
}

/** El paso que sigue, grande y con su botón. */
function NextCard({ step, actions, complete }: { step: OnboardingStep; actions: GuideActions; complete: boolean }) {
  const def = ONBOARDING_STEPS[step.key];
  const { icon: Icon, tone } = STEP_LOOK[step.key];
  return (
    <div className="animate-pop relative rounded-2xl border border-primary/30 bg-card p-4 shadow-sm ring-4 ring-secondary lg:w-96">
      <span className="absolute -top-2.5 left-4 rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">
        {complete ? 'Sugerencia' : 'Sigue'}
      </span>
      <div className="flex items-start gap-3 pt-1">
        <span className={cn('flex size-12 shrink-0 items-center justify-center rounded-xl', tone)}>
          <Icon aria-hidden className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-tight">{def.title}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">{step.note ?? def.about}</p>
        </div>
      </div>
      <StepAction step={step} actions={actions} primary className="mt-3 w-full" />
    </div>
  );
}

function StepCard({ step, number, isNext, actions }: { step: OnboardingStep; number: number | null; isNext: boolean; actions: GuideActions }) {
  const def = ONBOARDING_STEPS[step.key];
  const { icon: Icon, tone } = STEP_LOOK[step.key];
  const done = step.state === 'done';
  const when = step.at ? (step.key === 'appointment' ? formatDateTime(step.at) : formatDate(step.at)) : null;
  return (
    <article
      className={cn(
        'rounded-xl border bg-card p-3 shadow-[0_1px_2px_rgb(16_24_40/0.04)] transition-shadow hover:shadow-md',
        isNext && 'border-primary/40 ring-2 ring-primary/20',
      )}
    >
      <div className="flex items-start gap-3">
        <span className={cn('relative flex size-10 shrink-0 items-center justify-center rounded-xl', tone, done && 'opacity-80')}>
          <Icon aria-hidden className="size-5" />
          {done && (
            <span className="absolute -bottom-1 -right-1 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-card">
              <Check aria-hidden className="size-3" strokeWidth={3} />
            </span>
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            {number ? (
              <span className="text-xs font-semibold text-muted-foreground">Paso {number}</span>
            ) : (
              <span className="rounded-full bg-muted px-1.5 text-[11px] font-medium text-muted-foreground">Opcional</span>
            )}
            {isNext && <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">Sigue</span>}
          </div>
          <p className={cn('font-semibold leading-tight', done && 'text-muted-foreground')}>{def.title}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {step.note ?? def.about}
            {when && ` · ${when}`}
          </p>
        </div>
      </div>
      {!done && <StepAction step={step} actions={actions} primary={isNext} className="mt-2.5 w-full" size="sm" />}
      {done && (
        <button
          type="button"
          onClick={() => actions.goTo(def.section)}
          className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
        >
          Ver
          <ArrowRight aria-hidden className="size-3" />
        </button>
      )}
    </article>
  );
}

/** Botón del paso: casi siempre lleva a su pestaña; el portal se invita desde aquí mismo. */
function StepAction({
  step,
  actions,
  primary,
  className,
  size,
}: {
  step: OnboardingStep;
  actions: GuideActions;
  primary?: boolean;
  className?: string;
  size?: 'sm';
}) {
  const def = ONBOARDING_STEPS[step.key];
  const variant = primary ? 'default' : 'outline';
  if (step.key === 'portal') {
    if (step.note && actions.edit) {
      return (
        <Button variant={variant} size={size} className={className} onClick={actions.edit}>
          Agregar correo
          <ArrowRight aria-hidden className="size-4" />
        </Button>
      );
    }
    if (actions.invite) {
      return (
        <Button variant={variant} size={size} className={className} disabled={actions.invite.pending} onClick={actions.invite.run}>
          {actions.invite.pending ? 'Enviando…' : def.action}
          <ArrowRight aria-hidden className="size-4" />
        </Button>
      );
    }
    return <p className="mt-2 text-xs text-muted-foreground">La invitación la envía alguien que pueda editar clientes.</p>;
  }
  return (
    <Button variant={variant} size={size} className={className} onClick={() => actions.goTo(def.section)}>
      {def.action}
      <ArrowRight aria-hidden className="size-4" />
    </Button>
  );
}

/**
 * Tira corta del arranque para las otras pestañas: dónde va el cliente y el
 * paso que sigue, sin tapar la pestaña en la que se está trabajando.
 */
export function OnboardingStrip({
  onboarding,
  current,
  onOpen,
  onNext,
}: {
  onboarding: ClientOnboarding;
  current: string;
  onOpen: () => void;
  onNext: (section: string) => void;
}) {
  const { steps, done, total, next } = onboarding;
  const step = steps.find((s) => s.key === next);
  if (!step) return null;
  const def = ONBOARDING_STEPS[step.key];
  const { icon: Icon, tone } = STEP_LOOK[step.key];
  const here = def.section === current;
  return (
    <div className="animate-enter flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-sm">
      <Sprout done={done} total={total} className="size-10 shrink-0" />
      <div className="min-w-[12rem] flex-1">
        <button type="button" onClick={onOpen} className="text-xs font-semibold uppercase tracking-wider text-primary hover:underline">
          Arranque del plan · {done} de {total}
        </button>
        <p className="flex items-center gap-2 text-sm">
          <span className={cn('inline-flex size-6 shrink-0 items-center justify-center rounded-md', tone)}>
            <Icon aria-hidden className="size-3.5" />
          </span>
          <span className="min-w-0 truncate">
            {here ? 'Estás en el paso que sigue: ' : 'Sigue: '}
            <span className="font-semibold">{def.title}</span>
          </span>
        </p>
      </div>
      {!here && step.key !== 'portal' && (
        <Button size="sm" className="w-full sm:w-auto" onClick={() => onNext(def.section)}>
          {def.action}
          <ArrowRight aria-hidden className="size-4" />
        </Button>
      )}
      {step.key === 'portal' && (
        <Button size="sm" variant="outline" onClick={onOpen}>
          Ver los pasos
        </Button>
      )}
    </div>
  );
}
