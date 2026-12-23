import {
  type Appointment,
  APPOINTMENT_MODE_LABELS,
  APPOINTMENT_MODES,
  type AppointmentMode,
  type PortalAppointmentOptions,
  addDaysIso,
  dateInZone,
} from '@sn/shared';
import { type FormEvent, useState } from 'react';
import { CalendarCheck, CalendarDays, LoaderCircle, MapPin, Video } from 'lucide-react';
import { celebrate } from '@/components/form/celebrate';
import { ChoiceTiles } from '@/components/form/choices';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { AppointmentPlace, StatusBadge } from '@/features/appointments/appointment-item';
import { formatDay, formatTime, formatWhen, groupByDay } from '@/features/appointments/format';
import {
  useCancelPortalAppointment,
  usePortalAppointmentOptions,
  usePortalAppointments,
  usePortalSlots,
  useRequestAppointment,
} from '@/features/appointments/queries';
import { cn } from '@/lib/cn';
import { Loading } from '@/components/loading';

/** Una cita del cliente, con «Cancelar» cuando las reglas lo permiten. */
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
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium">{formatWhen(a.startsAt, tz)}</p>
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

/** Pedir una cita: con quién, qué servicio y un espacio libre de las próximas dos semanas. */
function RequestForm({ options, onDone }: { options: PortalAppointmentOptions; onDone: (sent: boolean) => void }) {
  const tz = options.timezone;
  const request = useRequestAppointment();
  const withSchedule = options.professionals.filter((p) => p.hasAvailability);
  const visible = options.services.filter((s) => s.isVisible);
  const [membershipId, setMembershipId] = useState(withSchedule[0]?.membershipId ?? '');
  const [serviceId, setServiceId] = useState(visible[0]?.id ?? '');
  const [startsAt, setStartsAt] = useState('');
  const [mode, setMode] = useState<AppointmentMode>('in_person');
  const [notes, setNotes] = useState('');
  // Si la persona definió cuánto dura cada cita, esa duración manda (D146).
  const proMinutes = withSchedule.find((p) => p.membershipId === membershipId)?.appointmentMinutes ?? null;
  const today = dateInZone(tz, new Date());
  const slots = usePortalSlots(membershipId ? { membershipId, serviceId, from: today, to: addDaysIso(today, 13) } : null);

  if (withSchedule.length === 0) {
    return <p className="text-sm text-muted-foreground">Tu equipo todavía no tiene horario de atención en línea. Escribiles para coordinar la cita.</p>;
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!startsAt) return;
    request.mutate(
      { membershipId, serviceId: serviceId || null, startsAt, mode, notes: notes || null },
      {
        onSuccess: () => {
          celebrate({ title: '¡Cita pedida!', description: `${formatDay(dateInZone(tz, new Date(startsAt)), tz)}, ${formatTime(startsAt, tz)}. Te avisamos cuando la confirmen.`, big: true });
          onDone(true);
        },
        onError: () => setStartsAt(''),
      },
    );
  };

  const days = groupByDay(slots.data?.slots ?? [], tz);

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id="req-pro" label="Con quién">
          <Select id="req-pro" value={membershipId} onChange={(e) => { setMembershipId(e.target.value); setStartsAt(''); }}>
            {withSchedule.map((p) => (
              <option key={p.membershipId} value={p.membershipId}>
                {p.name}
              </option>
            ))}
          </Select>
        </FormField>
        {visible.length > 0 && (
          <FormField id="req-service" label="Servicio">
            <Select id="req-service" value={serviceId} onChange={(e) => { setServiceId(e.target.value); setStartsAt(''); }}>
              {visible.map((s) => (
                <option key={s.id} value={s.id}>
                  {proMinutes ? s.name : `${s.name} (${s.durationMin ?? 60} min)`}
                </option>
              ))}
            </Select>
          </FormField>
        )}
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Elegí un espacio</legend>
        {slots.data && <p className="text-xs text-muted-foreground">Cada cita dura {slots.data.durationMin} minutos.</p>}
        {slots.isPending ? (
          <p className="text-sm text-muted-foreground">Buscando espacios…</p>
        ) : slots.error ? (
          <Alert>{slots.error.message}</Alert>
        ) : days.length === 0 ? (
          <p className="text-sm text-muted-foreground">No hay espacios libres en las próximas dos semanas. Probá con otra persona o escribile a tu equipo.</p>
        ) : (
          <div className="max-h-80 space-y-3 overflow-y-auto pr-1">
            {days.map(([day, list]) => (
              <div key={day}>
                <p className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-muted-foreground">
                  <CalendarDays aria-hidden className="size-4 text-primary" />
                  {formatDay(day, tz)}
                </p>
                <div className="flex flex-wrap gap-2">
                  {list.map((s) => (
                    <button
                      key={s.startsAt}
                      type="button"
                      aria-pressed={startsAt === s.startsAt}
                      onClick={() => setStartsAt(s.startsAt)}
                      className={cn(
                        'rounded-full border px-4 py-2 text-sm font-semibold tabular-nums transition-[background-color,border-color,color,transform] duration-200 active:scale-95',
                        startsAt === s.startsAt ? 'scale-105 border-primary bg-primary text-primary-foreground shadow-md' : 'bg-card hover:border-primary/40 hover:bg-secondary/50',
                      )}
                    >
                      {formatTime(s.startsAt, tz)}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id="req-mode" label="Modalidad" group>
          <ChoiceTiles
            name="req-mode"
            size="sm"
            columns="grid-cols-2"
            options={APPOINTMENT_MODES.map((m) => ({ value: m, label: APPOINTMENT_MODE_LABELS[m], icon: m === 'online' ? Video : MapPin, tone: m === 'online' ? 'bg-info-soft text-info-soft-foreground' : 'bg-secondary text-primary' }))}
            value={mode}
            onChange={setMode}
          />
        </FormField>
      </div>
      <FormField id="req-notes" label="Algo que quieras contar (opcional)">
        <Textarea id="req-notes" rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </FormField>
      {request.error && <Alert>{request.error.message}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" disabled={!startsAt || request.isPending}>
          {request.isPending ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <CalendarCheck className="size-4" aria-hidden />}
          Pedir la cita
        </Button>
        <Button type="button" variant="ghost" onClick={() => onDone(false)}>
          Cancelar
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Tu profesional confirma la solicitud y te llega un aviso.</p>
    </form>
  );
}

/** Citas del cliente en el portal: las próximas, pedir una nueva y las anteriores. */
export function PortalAppointmentsPage() {
  const options = usePortalAppointmentOptions();
  const list = usePortalAppointments();
  const [requesting, setRequesting] = useState(false);
  const [sent, setSent] = useState(false);

  const header = (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">Citas</h1>
      <p className="text-sm text-muted-foreground">Tus citas con el equipo y los espacios libres para pedir una.</p>
    </div>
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
            Con al menos {opts.rules.minNoticeHours} horas de anticipación y hasta {opts.rules.maxDaysAhead} días adelante.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!opts.canRequest ? (
            <p className="text-sm text-muted-foreground">
              Ya tenés {opts.rules.maxOpenPerClient} citas pendientes. Cuando pase alguna o la canceles, podés pedir otra.
            </p>
          ) : requesting ? (
            <RequestForm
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
            <p className="text-sm text-muted-foreground">No tenés citas próximas.</p>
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
