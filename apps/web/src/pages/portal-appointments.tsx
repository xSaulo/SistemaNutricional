import { type Appointment, type PortalAppointmentOptions } from '@sn/shared';
import { useState } from 'react';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { AppointmentPlace, StatusBadge } from '@/features/appointments/appointment-item';
import { BookingFlow } from '@/features/appointments/booking';
import { formatTime, formatWhen } from '@/features/appointments/format';
import {
  useCancelPortalAppointment,
  usePortalAppointmentOptions,
  usePortalAppointments,
} from '@/features/appointments/queries';
import { Loading } from '@/components/loading';
import { PortalHeader } from '@/components/portal-header';
import { CalendarDays } from 'lucide-react';
import { EmptyState } from '@/components/empty-state';
import { cn } from '@/lib/cn';

/** Una cita del cliente, con «Cancelar» cuando las reglas lo permiten. */
/** Cuadro con el día de la semana y el número de la cita, en la zona de la organización. */
function DateTile({ iso, timeZone, muted }: { iso: string; timeZone: string; muted?: boolean }) {
  const d = new Date(iso);
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-CR', { ...o, timeZone }).format(d);
  return (
    <div
      aria-hidden
      className={cn(
        'flex w-12 shrink-0 flex-col items-center rounded-2xl py-1.5',
        muted ? 'bg-muted text-muted-foreground' : 'bg-warning-soft text-warning-soft-foreground',
      )}
    >
      <span className="text-[10px] font-bold uppercase">{part({ weekday: 'short' }).replace('.', '')}</span>
      <span className="font-display text-xl font-bold leading-none">{part({ day: 'numeric' })}</span>
      <span className="text-[10px] font-semibold">{part({ month: 'short' }).replace('.', '')}</span>
    </div>
  );
}

function PortalAppointmentItem({ a, options }: { a: Appointment; options: PortalAppointmentOptions }) {
  const cancel = useCancelPortalAppointment();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const tz = options.timezone;
  const open = a.status === 'requested' || a.status === 'confirmed';
  const future = Date.parse(a.startsAt) > Date.now();
  const tooLate = a.status === 'confirmed' && Date.parse(a.startsAt) - Date.now() < options.rules.clientCancelHours * 3_600_000;

  return (
    <li className="space-y-2 py-3">
      <div className="flex items-start gap-3">
        <DateTile iso={a.startsAt} timeZone={tz} muted={!open || !future} />
        <div className="min-w-0 flex-1">
          {/* El día va en el cuadro de la izquierda; aquí la hora, y la fecha completa para lectores de pantalla. */}
          <p className="font-semibold">
            <span className="sr-only">{formatWhen(a.startsAt, tz)}</span>
            <span aria-hidden>{formatTime(a.startsAt, tz)}</span>
          </p>
          <p className="text-sm text-muted-foreground">
            {[a.professionalName, a.serviceName].filter(Boolean).join(' · ')}
          </p>
          <p className="text-sm">
            <AppointmentPlace a={a} />
          </p>
          {a.status === 'cancelled' && a.cancelledReason && <p className="text-sm text-muted-foreground">Motivo: {a.cancelledReason}</p>}
        </div>
        <StatusBadge status={a.status} />
      </div>
      {open && future && !asking && (
        tooLate ? (
          <p className="text-sm text-muted-foreground">
            Faltan menos de {options.rules.clientCancelHours} horas: para cancelarla, escribile a tu profesional.
          </p>
        ) : (
          <Button size="sm" variant="outline" onClick={() => setAsking(true)}>
            {a.status === 'requested' ? 'Retirar la solicitud' : 'Cancelar la cita'}
          </Button>
        )
      )}
      {asking && (
        <div className="flex flex-wrap items-end gap-2">
          <FormField id={`cancel-${a.id}`} label="Motivo (opcional)">
            <Input id={`cancel-${a.id}`} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </FormField>
          <Button
            size="sm"
            disabled={cancel.isPending}
            onClick={() => cancel.mutate({ id: a.id, body: { reason: reason || null } }, { onSuccess: () => setAsking(false) })}
          >
            Sí, cancelar
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
            No
          </Button>
        </div>
      )}
      {cancel.error && <Alert>{cancel.error.message}</Alert>}
    </li>
  );
}

/** Citas del cliente en el portal: las próximas, pedir una nueva y las anteriores. */
export function PortalAppointmentsPage() {
  const options = usePortalAppointmentOptions();
  const list = usePortalAppointments();
  const [requesting, setRequesting] = useState(false);
  const [sent, setSent] = useState(false);

  const header = (
    <PortalHeader icon={CalendarDays} tone="bg-warning-soft text-warning-soft-foreground" title="Citas" description="Tus citas con el equipo y los espacios libres para pedir una." />
  );
  if (options.isPending || list.isPending) {
    return (
      <div className="space-y-4">
        {header}
        <Loading />
      </div>
    );
  }
  const error = options.error ?? list.error;
  if (error || !options.data || !list.data) {
    return (
      <div className="space-y-4">
        {header}
        <Alert>{error?.message ?? 'No se pudieron cargar tus citas.'}</Alert>
      </div>
    );
  }
  const opts = options.data;
  const upcoming = list.data.pages[0]?.upcoming ?? [];
  const past = list.data.pages.flatMap((p) => p.past);

  return (
    <div className="space-y-4">
      {header}
      {sent && <Alert tone="info">Listo, pediste la cita. Te avisamos cuando la confirmen.</Alert>}
      <Card>
        <CardHeader>
          <CardTitle>Pedir una cita</CardTitle>
          <CardDescription>
            Elegí un espacio libre, también de hoy, hasta {opts.rules.maxDaysAhead} días adelante.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!opts.canRequest ? (
            <p className="text-sm text-muted-foreground">
              Ya tenés {opts.rules.maxOpenPerClient} citas pendientes. Cuando pase alguna o la canceles, podés pedir otra.
            </p>
          ) : requesting ? (
            <BookingFlow
              options={opts}
              onDone={(ok) => {
                setRequesting(false);
                setSent(ok);
              }}
            />
          ) : (
            <Button
              onClick={() => {
                setSent(false);
                setRequesting(true);
              }}
            >
              Pedir una cita
            </Button>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Próximas</CardTitle>
        </CardHeader>
        <CardContent>
          {upcoming.length === 0 ? (
            <EmptyState compact icon={CalendarDays} title="No tenés citas próximas" description="Pedí una arriba, cuando te quede bien." />
          ) : (
            <ul className="divide-y">
              {upcoming.map((a) => (
                <PortalAppointmentItem key={a.id} a={a} options={opts} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      {past.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Anteriores</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <ul className="divide-y">
              {past.map((a) => (
                <PortalAppointmentItem key={a.id} a={a} options={opts} />
              ))}
            </ul>
            {list.hasNextPage && (
              <Button variant="outline" size="sm" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                Ver más
              </Button>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
