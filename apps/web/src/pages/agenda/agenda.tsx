import { addDaysIso, type Appointment, dateInZone, mondayOf } from '@sn/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { AppointmentForm } from '@/features/appointments/appointment-form';
import { AppointmentItem } from '@/features/appointments/appointment-item';
import { formatDay, groupByDay } from '@/features/appointments/format';
import { useAgenda, useAgendaOptions, useAppointmentRequests } from '@/features/appointments/queries';

const ALL = 'todos';

/** Agenda de la semana: citas confirmadas, solicitudes del portal y citas nuevas. */
export function AgendaPage() {
  const options = useAgendaOptions();
  const requests = useAppointmentRequests();
  const tz = options.data?.timezone ?? 'America/Costa_Rica';
  const [week, setWeek] = useState<string | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [form, setForm] = useState<{ editing?: Appointment } | null>(null);

  const thisWeek = mondayOf(dateInZone(tz));
  const from = week ?? thisWeek;
  const to = addDaysIso(from, 6);
  const professionals = options.data?.professionals ?? [];
  const selected = who ?? options.data?.ownMembershipId ?? professionals[0]?.membershipId ?? '';
  const ids = selected === ALL ? professionals.map((p) => p.membershipId) : selected ? [selected] : [];
  const agenda = useAgenda(from, to, ids, !!options.data && ids.length > 0);
  const several = ids.length > 1;

  if (options.isPending) return <p className="text-muted-foreground">Cargando…</p>;
  if (options.error) return <Alert>{options.error.message}</Alert>;
  const opts = options.data;

  const own = opts.professionals.find((p) => p.membershipId === opts.ownMembershipId);
  const days = groupByDay(agenda.data?.appointments ?? [], tz);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Agenda"
        description="Tus citas de la semana y las solicitudes que llegan del portal."
        actions={
          <>
            <Link to="/app/agenda/horario" className={buttonVariants({ variant: 'outline' })}>
              Horario de atención
            </Link>
            {opts.professionals.length > 0 && !form && <Button onClick={() => setForm({})}>Nueva cita</Button>}
          </>
        }
      />

      {opts.professionals.length === 0 && (
        <Alert tone="info">Todavía no hay profesionales activos en el equipo. Las citas son con alguien que atiende (no con el rol de asistente).</Alert>
      )}
      {own && !own.hasAvailability && (
        <Alert tone="info">
          No tenés horario de atención, así que tus clientes no pueden pedirte citas desde el portal.{' '}
          <Link to="/app/agenda/horario" className="font-medium underline">
            Configuralo
          </Link>
          .
        </Alert>
      )}

      {form && (
        <Card>
          <CardHeader>
            <CardTitle>{form.editing ? 'Cambiar la cita' : 'Nueva cita'}</CardTitle>
            {!form.editing && <CardDescription>Queda confirmada y le avisamos al cliente si tiene acceso al portal.</CardDescription>}
          </CardHeader>
          <CardContent>
            <AppointmentForm
              key={form.editing?.id ?? 'nueva'}
              options={opts}
              editing={form.editing}
              defaultMembershipId={selected !== ALL ? selected : null}
              onDone={() => setForm(null)}
            />
          </CardContent>
        </Card>
      )}

      {requests.data && requests.data.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Solicitudes por confirmar</CardTitle>
            <CardDescription>Las pidieron tus clientes desde el portal. Al confirmar o rechazar, le avisamos a la persona.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {requests.data.map((a) => (
                <AppointmentItem key={a.id} a={a} timeZone={tz} show={opts.professionals.length > 1 ? 'both' : 'client'} manageable withDate onEdit={(editing) => setForm({ editing })} />
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => setWeek(addDaysIso(from, -7))}>
          Semana anterior
        </Button>
        <Button variant="ghost" size="sm" disabled={from === thisWeek} onClick={() => setWeek(null)}>
          Esta semana
        </Button>
        <Button variant="outline" size="sm" onClick={() => setWeek(addDaysIso(from, 7))}>
          Semana siguiente
        </Button>
        <p className="text-sm font-medium">
          Del {formatDay(from, tz).toLowerCase()} al {formatDay(to, tz).toLowerCase()}
        </p>
        {opts.professionals.length > 1 && (
          <Select aria-label="Agenda de" className="ml-auto w-auto" value={selected} onChange={(e) => setWho(e.target.value)}>
            {opts.professionals.map((p) => (
              <option key={p.membershipId} value={p.membershipId}>
                {p.membershipId === opts.ownMembershipId ? `Mi agenda (${p.name})` : p.name}
              </option>
            ))}
            <option value={ALL}>Todo el equipo</option>
          </Select>
        )}
      </div>

      {agenda.error && <Alert>{agenda.error.message}</Alert>}
      {agenda.isLoading ? (
        <p className="text-muted-foreground">Cargando…</p>
      ) : days.length === 0 ? (
        <p className="text-muted-foreground">No hay citas esta semana.</p>
      ) : (
        <div className="space-y-4">
          {days.map(([day, items]) => (
            <Card key={day}>
              <CardHeader>
                <CardTitle className="text-base">{formatDay(day, tz)}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="divide-y">
                  {items.map((a) => (
                    <AppointmentItem key={a.id} a={a} timeZone={tz} show={several ? 'both' : 'client'} manageable onEdit={(editing) => setForm({ editing })} />
                  ))}
                </ul>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
