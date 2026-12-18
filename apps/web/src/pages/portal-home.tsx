import { addDaysIso } from '@sn/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Card, CardContent } from '@/components/ui/card';
import { useCurrentSession } from '@/features/auth/require-session';
import { ChecklistDayView, DayNav, ProgressBar } from '@/features/checklist/checklist-day';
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
  const week = usePortalAdherence(today ? addDaysIso(today, -6) : '', today, !!today);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight">Hola, {session.user.firstName}</h1>
        <p className="text-sm text-muted-foreground">
          Marcá lo que vas cumpliendo de tu plan.{' '}
          <Link to="/portal/guias" className="text-primary hover:underline">
            ¿Cómo medir las porciones?
          </Link>
        </p>
      </div>
      <PendingQuestionnaireNotice />

      {week.data && week.data.averagePct !== null && (
        <Card>
          <CardContent className="space-y-2 pt-6 text-sm">
            <div className="flex items-baseline justify-between gap-2">
              <p>Tus últimos días</p>
              <p className="font-semibold tabular-nums">{formatNumber(week.data.averagePct, 0)} %</p>
            </div>
            <ProgressBar value={week.data.averagePct} max={100} label="Cumplimiento de los últimos días" />
          </CardContent>
        </Card>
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
