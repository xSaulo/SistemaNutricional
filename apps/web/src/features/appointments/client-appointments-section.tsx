import type { Appointment } from '@sn/shared';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CalendarPlus } from 'lucide-react';
import { AppointmentForm } from './appointment-form';
import { AppointmentItem } from './appointment-item';
import { useAgendaOptions, useClientAppointments } from './queries';
import { Loading } from '@/components/loading';
import { useCan } from '@/features/auth/permissions';
import { useConsultationLinks } from '@/features/records/queries';

/** Pestaña «Citas» de la ficha: próximas y pasadas del cliente, y una cita nueva con el cliente fijo. */
export function ClientAppointmentsSection({ client, editable }: { client: { id: string; name: string }; editable: boolean }) {
  const options = useAgendaOptions();
  const list = useClientAppointments(client.id);
  const [form, setForm] = useState<Appointment | 'new' | null>(null);
  const can = useCan();
  const consults = editable && can('records.write');
  const shown = list.data?.pages.flatMap((p) => [...p.upcoming, ...p.past]) ?? [];
  const links = useConsultationLinks(
    shown.map((a) => a.id),
    consults,
  );

  if (options.isPending || list.isPending) return <Loading />;
  const error = options.error ?? list.error;
  if (error || !options.data || !list.data) return <Alert>{error?.message ?? 'No se pudieron cargar las citas.'}</Alert>;

  const opts = options.data;
  const tz = opts.timezone;
  const managed = new Set(opts.professionals.map((p) => p.membershipId));
  const pages = list.data.pages;
  const upcoming = pages[0]?.upcoming ?? [];
  const past = pages.flatMap((p) => p.past);

  const item = (a: Appointment) => (
    <AppointmentItem
      key={a.id}
      a={a}
      timeZone={tz}
      show="professional"
      withDate
      manageable={editable && managed.has(a.membershipId)}
      onEdit={(x) => setForm(x)}
      consultation={consults && links.isSuccess ? (links.data.get(a.id) ?? null) : undefined}
    />
  );

  return (
    <div className="space-y-4">
      {form && <AppointmentForm options={opts} client={client} editing={form === 'new' ? undefined : form} onDone={() => setForm(null)} />}
      {editable && opts.professionals.length > 0 && (
        <Button onClick={() => setForm('new')}>
          <CalendarPlus className="size-4" aria-hidden />
          Nueva cita
        </Button>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Próximas</CardTitle>
        </CardHeader>
        <CardContent>
          {upcoming.length === 0 ? (
            <p className="text-sm text-muted-foreground">No tiene citas próximas.</p>
          ) : (
            <ul className="divide-y">{upcoming.map(item)}</ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Anteriores</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {past.length === 0 ? (
            <p className="text-sm text-muted-foreground">Todavía no hay citas anteriores.</p>
          ) : (
            <ul className="divide-y">{past.map(item)}</ul>
          )}
          {list.hasNextPage && (
            <Button variant="outline" size="sm" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
              Ver más
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
