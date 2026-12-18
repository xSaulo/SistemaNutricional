import { addDaysIso } from '@sn/shared';
import { ChevronRight, Flame } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { useCurrentSession } from '@/features/auth/require-session';
import { ChecklistDayView, DayNav } from '@/features/checklist/checklist-day';
import { useChecklistActions, usePortalAdherence, usePortalDay } from '@/features/checklist/queries';
import { formatNumber } from '@/lib/format';
import { PendingQuestionnaireNotice } from './portal-questionnaire';

/** Inicio del portal del cliente: el checklist del día. */
export function PortalHomePage() {
  const session = useCurrentSession();
  const [date, setDate] = useState('');
  const day = usePortalDay(date);
  const actions = useChecklistActions(date);
  const today = day.data?.today ?? '';
  const todayText = new Intl.DateTimeFormat('es-CR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const week = usePortalAdherence(today ? addDaysIso(today, -6) : '', today, !!today);

  return (
    <div className="stagger space-y-4">
      <div>
        <p className="text-sm font-medium text-muted-foreground first-letter:uppercase">{todayText}</p>
        <h1 className="text-2xl font-bold tracking-tight">Hola, {session.user.firstName}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Marcá lo que vas cumpliendo de tu plan.{' '}
          <Link to="/portal/guias" className="font-semibold text-primary hover:underline">
            ¿Cómo medir las porciones?
          </Link>
        </p>
      </div>
      <PendingQuestionnaireNotice />

      {week.data && week.data.averagePct !== null && (
        <Link to="/portal/avance" className="flex items-center gap-4 rounded-xl border bg-card p-4 shadow-[0_1px_2px_rgb(16_24_40/0.04)] transition-colors hover:border-primary/40">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-warning-soft text-warning-soft-foreground">
            <Flame aria-hidden className="size-5" />
          </span>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <p className="font-semibold">Tus últimos 7 días</p>
              <p className="text-lg font-bold tabular-nums text-primary">{formatNumber(week.data.averagePct, 0)} %</p>
            </div>
            <div
              className="h-2 overflow-hidden rounded-full bg-secondary"
              role="progressbar"
              aria-label="Cumplimiento de los últimos días"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={week.data.averagePct}
            >
              <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, week.data.averagePct)}%` }} />
            </div>
          </div>
          <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        </Link>
      )}

      {day.error && !day.data && <Alert>No pudimos cargar tu día. Probá de nuevo en un momento.</Alert>}
      {day.data && (
        <>
          <DayNav date={day.data.date} today={day.data.today} onChange={(d) => setDate(d === day.data!.today ? '' : d)} />
          <ChecklistDayView
            day={day.data}
            audience="client"
            busy={actions.isPending || day.isPlaceholderData}
            error={actions.error}
            onAction={(a) => actions.mutate(a)}
          />
        </>
      )}
      {day.isPending && <p className="text-sm text-muted-foreground">Cargando tu día…</p>}
    </div>
  );
}
