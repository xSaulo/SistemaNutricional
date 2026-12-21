import { type ClientOnboardingRow, ONBOARDING_STEPS, type OnboardingStepKey } from '@sn/shared';
import { Sprout as SproutIcon } from 'lucide-react';
import { Link } from 'react-router';
import { Initials } from '@/components/ui/avatar';
import { cn } from '@/lib/cn';
import { STEP_LOOK, StepTrack } from './look';

type Column = { key: OnboardingStepKey | 'ready'; title: string; rows: ClientOnboardingRow[] };

/**
 * Tablero de arranque de la lista de clientes (D144): una columna por paso
 * obligatorio y una de «En marcha». Cada cliente está en la columna del paso
 * que le sigue, así se ve de un vistazo quién está en qué. No se arrastra:
 * un cliente avanza cuando se hace el paso en su ficha.
 */
export function OnboardingBoard({ rows }: { rows: ClientOnboardingRow[] }) {
  const order = (Object.keys(ONBOARDING_STEPS) as OnboardingStepKey[]).filter((k) => !ONBOARDING_STEPS[k].optional);
  const columns: Column[] = [
    ...order.map((key) => ({ key, title: ONBOARDING_STEPS[key].title, rows: rows.filter((r) => !r.onboarding.complete && r.onboarding.next === key) })),
    { key: 'ready' as const, title: 'En marcha', rows: rows.filter((r) => r.onboarding.complete) },
  ];

  return (
    <div className="grid gap-3 p-3 sm:grid-cols-2 sm:p-4 lg:grid-cols-4">
      {columns.map((col) => {
        const look = col.key === 'ready' ? { icon: SproutIcon, tone: 'bg-accent-soft text-accent-soft-foreground' } : STEP_LOOK[col.key];
        const number = col.key === 'ready' ? null : order.indexOf(col.key) + 1;
        return (
          <section key={col.key} aria-label={col.title} className={cn('flex flex-col rounded-2xl border bg-muted/60 p-2', col.key === 'ready' && 'bg-secondary/60')}>
            <header className="flex items-center gap-2.5 px-1.5 pb-2 pt-1">
              <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg', look.tone)}>
                <look.icon aria-hidden className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                {number && <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Paso {number}</p>}
                <h3 className="truncate text-sm font-semibold leading-tight">{col.title}</h3>
              </div>
              <span className="rounded-full bg-card px-2 py-0.5 text-xs font-semibold text-muted-foreground ring-1 ring-border">{col.rows.length}</span>
            </header>
            <ul className="stagger flex flex-1 flex-col gap-2">
              {col.rows.map(({ client, onboarding }) => {
                const step = onboarding.steps.find((s) => s.key === onboarding.next);
                return (
                  <li key={client.id}>
                    <Link
                      to={`/app/clientes/${client.id}`}
                      className="block rounded-xl border bg-card p-3 shadow-[0_1px_2px_rgb(16_24_40/0.04)] transition-[box-shadow,border-color] hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="flex items-center gap-2.5">
                        <Initials name={`${client.firstName} ${client.lastName}`} className="size-8 text-xs" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">
                            {client.firstName} {client.lastName}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {onboarding.done} de {onboarding.total} listos
                          </span>
                        </span>
                      </span>
                      <StepTrack states={onboarding.steps.filter((s) => !s.optional).map((s) => s.state)} className="mt-2.5" />
                      {step?.state === 'doing' && step.note && <span className="mt-2 block text-xs text-warning-soft-foreground">{step.note}</span>}
                    </Link>
                  </li>
                );
              })}
              {col.rows.length === 0 && (
                <li className="flex min-h-16 items-center justify-center rounded-xl border border-dashed border-input px-3 text-center text-xs text-muted-foreground">Nadie en este paso</li>
              )}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
