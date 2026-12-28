import {
  type AgendaOptions,
  type Appointment,
  APPOINTMENT_MODE_LABELS,
  APPOINTMENT_MODES,
  type AppointmentMode,
  bookingDuration,
  type ClientSummary,
  type Page,
  sentence,
  zonedDateTimeToUtc,
} from '@sn/shared';
import { useQuery } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { CalendarClock, CalendarDays, CalendarPlus, CircleDashed, type LucideIcon, MapPin, Search, Stethoscope, UserRound, Users, Video } from 'lucide-react';
import { FormField } from '@/components/form-field';
import { celebrate } from '@/components/form/celebrate';
import { ChoiceTiles, NumberStepper } from '@/components/form/choices';
import { FormSheet, type SheetStep } from '@/components/form/form-sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { api, fieldErrorsOf } from '@/lib/api';
import { dayOf, formatTime } from './format';
import { useCreateAppointment, useUpdateAppointment } from './queries';

/** Buscador de clientes (sin archivados) para agendar. */
function ClientPicker({ value, onChange, error }: { value: { id: string; name: string } | null; onChange: (c: { id: string; name: string } | null) => void; error?: string }) {
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  const results = useQuery({
    queryKey: ['clients', { q, status: 'current', picker: true }],
    queryFn: () => api<Page<ClientSummary>>(`/clients?${new URLSearchParams({ status: 'current', limit: '8', q })}`),
    enabled: q.length >= 2,
  });

  if (value) {
    return (
      <div className="animate-pop flex items-center gap-3 rounded-xl border border-primary/40 bg-secondary/60 p-3">
        <UserRound aria-hidden className="size-5 text-primary" />
        <p className="flex-1 font-semibold">{value.name}</p>
        <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)}>
          Cambiar
        </Button>
      </div>
    );
  }
  return (
    <FormField id="appt-client" label="Cliente" error={error}>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input id="appt-client" className="pl-9" placeholder="Buscá por nombre, código o correo" value={search} onChange={(e) => setSearch(e.target.value)} aria-invalid={!!error} />
      </div>
      {q.length >= 2 && (
        <ul className="animate-pop mt-2 divide-y overflow-hidden rounded-xl border">
          {results.isLoading && <li className="px-3 py-2 text-sm text-muted-foreground">Buscando…</li>}
          {results.data?.items.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">No encontramos clientes con ese nombre.</li>}
          {results.data?.items.map((c) => (
            <li key={c.id}>
              <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => onChange({ id: c.id, name: `${c.firstName} ${c.lastName}`.trim() })}>
                {c.firstName} {c.lastName} <span className="text-muted-foreground">· {c.code}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </FormField>
  );
}

const MODE_LOOK: Record<AppointmentMode, { icon: LucideIcon; tone: string }> = {
  in_person: { icon: MapPin, tone: 'bg-secondary text-primary' },
  online: { icon: Video, tone: 'bg-info-soft text-info-soft-foreground' },
};

const hhmmIn = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

/**
 * Crear o cambiar una cita del equipo. Las horas se escriben en la zona de la
 * organización. Una cita que crea el equipo queda confirmada.
 */
export function AppointmentForm({
  options,
  client,
  editing,
  defaultMembershipId,
  defaultDate,
  defaultTime,
  onDone,
}: {
  options: AgendaOptions;
  /** Cliente fijo (en su ficha). */
  client?: { id: string; name: string };
  editing?: Appointment;
  defaultMembershipId?: string | null;
  defaultDate?: string;
  /** Hora "HH:MM" ya elegida, por ejemplo un espacio libre de la agenda. */
  defaultTime?: string;
  onDone: () => void;
}) {
  const tz = options.timezone;
  const create = useCreateAppointment();
  const update = useUpdateAppointment();
  const mutation = editing ? update : create;
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(client ?? null);
  const [membershipId, setMembershipId] = useState(
    editing?.membershipId ?? defaultMembershipId ?? options.ownMembershipId ?? options.professionals[0]?.membershipId ?? '',
  );
  const [serviceId, setServiceId] = useState(editing?.serviceId ?? '');
  const [date, setDate] = useState(editing ? dayOf(editing.startsAt, tz) : (defaultDate ?? ''));
  const [time, setTime] = useState(editing ? hhmmIn(editing.startsAt, tz) : (defaultTime ?? ''));
  const service = options.services.find((s) => s.id === serviceId);
  const editingDuration = editing ? Math.round((Date.parse(editing.endsAt) - Date.parse(editing.startsAt)) / 60_000) : null;
  const [duration, setDuration] = useState(editingDuration ? String(editingDuration) : '');
  const [mode, setMode] = useState<AppointmentMode>(editing?.mode ?? 'in_person');
  const [location, setLocation] = useState(editing?.location ?? '');
  const [meetingUrl, setMeetingUrl] = useState(editing?.meetingUrl ?? '');
  const [notes, setNotes] = useState(editing?.notes ?? '');
  const [local, setLocal] = useState<Record<string, string>>({});
  const fields = { ...fieldErrorsOf(mutation.error), ...local };
  // La duración de la persona que atiende manda sobre la del servicio (D146).
  const professionalMinutes = options.professionals.find((p) => p.membershipId === membershipId)?.appointmentMinutes;
  const defaultDuration = bookingDuration(professionalMinutes, service?.durationMin);

  const done = (title: string) => () => {
    celebrate({ title, description: `${picked?.name ?? ''} · ${new Intl.DateTimeFormat('es-CR', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`))}, ${time}`.replace(/^ · /, '') });
    onDone();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const errors: Record<string, string> = {};
    if (!picked) errors.clientId = 'Elegí a la persona.';
    if (!membershipId) errors.membershipId = 'Elegí con quién es la cita.';
    if (!date) errors.date = 'Elegí la fecha.';
    if (!time) errors.time = 'Elegí la hora.';
    setLocal(errors);
    if (Object.keys(errors).length) return;
    const startsAt = zonedDateTimeToUtc(date, time, tz).toISOString();
    const common = {
      membershipId,
      serviceId: serviceId || null,
      startsAt,
      durationMin: duration ? Number(duration) : null,
      mode,
      location: mode === 'in_person' ? location : null,
      meetingUrl: mode === 'online' ? meetingUrl : null,
      notes,
    };
    if (editing) {
      update.mutate({ id: editing.id, body: { ...common, durationMin: duration ? Number(duration) : (editingDuration ?? undefined) } }, { onSuccess: done('Cita cambiada') });
    } else {
      create.mutate({ ...common, clientId: picked!.id }, { onSuccess: done('Cita agendada') });
    }
  };

  const unknownError = mutation.error && !Object.keys(fieldErrorsOf(mutation.error)).length;
  const few = options.professionals.length <= 6;
  const initials = (name: string) =>
    name
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase();

  const steps: SheetStep[] = [
    {
      key: 'who',
      title: 'Con quién',
      icon: Users,
      done: !!picked && !!membershipId,
      hasError: !!(fields.clientId || fields.membershipId || fields.serviceId),
      content: (
        <>
          {editing ? (
            <div className="flex items-center gap-3 rounded-xl bg-secondary/70 p-3 text-sm">
              <CalendarClock aria-hidden className="size-5 text-primary" />
              <p>
                Cita de <span className="font-semibold">{editing.clientName}</span>, ahora a las {sentence(formatTime(editing.startsAt, tz))}
              </p>
            </div>
          ) : client ? (
            <div className="flex items-center gap-3 rounded-xl bg-secondary/70 p-3 text-sm">
              <UserRound aria-hidden className="size-5 text-primary" />
              <p>
                Cita para <span className="font-semibold">{client.name}</span>
              </p>
            </div>
          ) : (
            <ClientPicker value={picked} onChange={setPicked} error={fields.clientId} />
          )}
          <FormField id="appt-member" label="Con quién es la cita" group={few} error={fields.membershipId}>
            {few ? (
              <ChoiceTiles
                name="appt-member"
                size="sm"
                columns="sm:grid-cols-2"
                options={options.professionals.map((p) => ({ value: p.membershipId, label: p.name, icon: undefined, description: undefined }))}
                value={membershipId}
                onChange={setMembershipId}
                lead={(o) => <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">{initials(o.label)}</span>}
              />
            ) : (
              <Select id="appt-member" value={membershipId} onChange={(e) => setMembershipId(e.target.value)}>
                {options.professionals.map((p) => (
                  <option key={p.membershipId} value={p.membershipId}>
                    {p.name}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
          {options.services.length > 0 && (
            <FormField id="appt-service" label="Servicio" group error={fields.serviceId}>
              <ChoiceTiles
                name="appt-service"
                size="sm"
                columns="sm:grid-cols-2"
                options={[
                  { value: '', label: 'Sin servicio', icon: CircleDashed },
                  ...options.services.map((sv) => ({ value: sv.id, label: sv.name, icon: Stethoscope, tone: 'bg-secondary text-primary', description: !professionalMinutes && sv.durationMin ? `${sv.durationMin} min` : undefined })),
                ]}
                value={serviceId}
                onChange={setServiceId}
              />
            </FormField>
          )}
        </>
      ),
    },
    {
      key: 'when',
      title: 'Cuándo',
      icon: CalendarDays,
      done: !!date && !!time,
      hasError: !!(fields.date || fields.time || fields.startsAt || fields.durationMin),
      content: (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="appt-date" label="Fecha" error={fields.date}>
              <Input id="appt-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={!!fields.date} />
            </FormField>
            <FormField id="appt-time" label="Hora" error={fields.time ?? fields.startsAt}>
              <Input id="appt-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-invalid={!!(fields.time ?? fields.startsAt)} />
            </FormField>
          </div>
          <FormField id="appt-duration" label="Duración" hint={duration ? undefined : `Si lo dejás en blanco: ${editingDuration ?? defaultDuration} min.`} error={fields.durationMin}>
            <NumberStepper
              id="appt-duration"
              value={duration}
              onChange={setDuration}
              step={5}
              min={10}
              max={480}
              start={editingDuration ?? defaultDuration}
              unit="min"
              invalid={!!fields.durationMin}
            />
          </FormField>
          <p className="text-xs text-muted-foreground">Las horas son de la zona de la organización ({tz}).</p>
        </>
      ),
    },
    {
      key: 'where',
      title: 'Dónde',
      icon: MapPin,
      done: mode === 'in_person' ? true : !!meetingUrl.trim(),
      hasError: !!(fields.location || fields.meetingUrl || fields.notes),
      content: (
        <>
          <FormField id="appt-mode" label="Modalidad" group>
            <ChoiceTiles
              name="appt-mode"
              columns="grid-cols-2"
              options={APPOINTMENT_MODES.map((m) => ({ value: m, label: APPOINTMENT_MODE_LABELS[m], ...MODE_LOOK[m] }))}
              value={mode}
              onChange={setMode}
            />
          </FormField>
          {mode === 'in_person' ? (
            <FormField id="appt-location" label="Lugar (opcional)" error={fields.location}>
              <Input id="appt-location" maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Por ejemplo: consultorio 2" />
            </FormField>
          ) : (
            <FormField id="appt-url" label="Enlace de la videollamada (opcional)" error={fields.meetingUrl}>
              <Input id="appt-url" type="url" placeholder="https://" maxLength={500} value={meetingUrl} onChange={(e) => setMeetingUrl(e.target.value)} />
            </FormField>
          )}
          <FormField id="appt-notes" label="Notas" hint="Las ve el cliente." error={fields.notes}>
            <Textarea id="appt-notes" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>
        </>
      ),
    },
  ];

  return (
    <FormSheet
      onClose={onDone}
      onSubmit={submit}
      icon={CalendarPlus}
      tone="bg-warning-soft text-warning-soft-foreground"
      eyebrow="Agenda"
      title={editing ? 'Cambiar la cita' : 'Nueva cita'}
      description={editing ? undefined : 'Queda confirmada y le avisamos al cliente si tiene acceso al portal.'}
      steps={steps}
      pending={mutation.isPending}
      error={unknownError ? mutation.error!.message : null}
      submitLabel={editing ? 'Guardar cambios' : 'Agendar cita'}
    />
  );
}
