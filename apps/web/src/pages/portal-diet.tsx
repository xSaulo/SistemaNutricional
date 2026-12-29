import { addDaysIso } from '@sn/shared';
import { BookOpen } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Loading } from '@/components/loading';
import { DietDayView, mondayOf, PdfButton } from '@/features/checklist/diet-day';
import { useChecklistActions, usePortalAdherence, usePortalDay } from '@/features/checklist/queries';

const titleFmt = new Intl.DateTimeFormat('es-CR', { weekday: 'long', day: 'numeric', month: 'long' });

/** «Dieta» del portal (D163): el día del plan con calorías, macros y check por alimento. */
export function PortalDietPage() {
  const [date, setDate] = useState('');
  const day = usePortalDay(date);
  const actions = useChecklistActions(date);
  const current = day.data?.date ?? '';
  const monday = current ? mondayOf(current) : '';
  const week = usePortalAdherence(monday, monday ? addDaysIso(monday, 6) : '', !!monday);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted-foreground first-letter:uppercase">
            {current ? (current === day.data?.today ? 'Hoy, ' : '') + titleFmt.format(new Date(`${current}T12:00:00`)) : '\u00a0'}
          </p>
          <h1 className="text-2xl font-bold tracking-tight">Dieta</h1>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
        {day.data?.plan && <PdfButton to="/portal-imprimir/dieta" label="Bajar mi plan alimenticio en PDF" />}
        <Link
          to="/portal/guias"
          className="mt-1 inline-flex shrink-0 items-center gap-1.5 rounded-full bg-card px-3 py-2 text-xs font-semibold text-primary shadow-sm ring-1 ring-border hover:bg-secondary"
        >
          <BookOpen aria-hidden className="size-4" /> Medir porciones
        </Link>
        </div>
      </div>
      {day.error && !day.data && <Alert>No pudimos cargar tu día. Probá de nuevo en un momento.</Alert>}
      {day.data && (
        <DietDayView
          day={day.data}
          weekDays={week.data?.days}
          onSelectDate={(d) => setDate(d === day.data!.today ? '' : d)}
          onAction={(a) => actions.mutate(a)}
          error={actions.error}
        />
      )}
      {day.isPending && <Loading lines={4} />}
    </div>
  );
}
