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
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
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
      <div className="flex items-center gap-2">
        <p className="font-medium">{value.name}</p>
        <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)}>
          Cambiar
        </Button>
      </div>
    );
  }
  return (
    <FormField id="appt-client" label="Cliente" error={error}>
      <Input id="appt-client" placeholder="Buscá por nombre, código o correo" value={search} onChange={(e) => setSearch(e.target.value)} aria-invalid={!!error} />
      {q.length >= 2 && (
        <ul className="divide-y rounded-md border">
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
  onDone,
}: {
  options: AgendaOptions;
  /** Cliente fijo (en su ficha). */
  client?: { id: string; name: string };
  editing?: Appointment;
  defaultMembershipId?: string | null;
  defaultDate?: string;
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
  const [time, setTime] = useState(editing ? hhmmIn(editing.startsAt, tz) : '');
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
      update.mutate({ id: editing.id, body: { ...common, durationMin: duration ? Number(duration) : (editingDuration ?? undefined) } }, { onSuccess: onDone });
    } else {
      create.mutate({ ...common, clientId: picked!.id }, { onSuccess: onDone });
    }
  };

  const unknownError = mutation.error && !Object.keys(fieldErrorsOf(mutation.error)).length;

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {editing ? (
        <p className="text-sm">
          Cita de <span className="font-medium">{editing.clientName}</span>, ahora a las {sentence(formatTime(editing.startsAt, tz))}
        </p>
      ) : client ? null : (
        <ClientPicker value={picked} onChange={setPicked} error={fields.clientId} />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id="appt-member" label="Con quién" error={fields.membershipId}>
          <Select id="appt-member" value={membershipId} onChange={(e) => setMembershipId(e.target.value)}>
            {options.professionals.map((p) => (
              <option key={p.membershipId} value={p.membershipId}>
                {p.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id="appt-service" label="Servicio" error={fields.serviceId}>
          <Select id="appt-service" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
            <option value="">Sin servicio</option>
            {options.services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.durationMin ? ` (${s.durationMin} min)` : ''}
              </option>
            ))}
          </Select>
        </FormField>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <FormField id="appt-date" label="Fecha" error={fields.date}>
          <Input id="appt-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={!!fields.date} />
        </FormField>
        <FormField id="appt-time" label="Hora" error={fields.time ?? fields.startsAt}>
          <Input id="appt-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-invalid={!!(fields.time ?? fields.startsAt)} />
        </FormField>
        <FormField id="appt-duration" label="Duración (min)" error={fields.durationMin}>
          <Input
            id="appt-duration"
            type="number"
            inputMode="numeric"
            min={10}
            max={480}
            step={5}
            placeholder={String(editingDuration ?? defaultDuration)}
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
          />
        </FormField>
      </div>
      <div className="grid gap-3 sm:grid-cols-[auto_1fr]">
        <FormField id="appt-mode" label="Modalidad">
          <Select id="appt-mode" value={mode} onChange={(e) => setMode(e.target.value as AppointmentMode)}>
            {APPOINTMENT_MODES.map((m) => (
              <option key={m} value={m}>
                {APPOINTMENT_MODE_LABELS[m]}
              </option>
            ))}
          </Select>
        </FormField>
        {mode === 'in_person' ? (
          <FormField id="appt-location" label="Lugar (opcional)" error={fields.location}>
            <Input id="appt-location" maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)} />
          </FormField>
        ) : (
          <FormField id="appt-url" label="Enlace de la videollamada (opcional)" error={fields.meetingUrl}>
            <Input id="appt-url" type="url" placeholder="https://" maxLength={500} value={meetingUrl} onChange={(e) => setMeetingUrl(e.target.value)} />
          </FormField>
        )}
      </div>
      <FormField id="appt-notes" label="Notas (las ve el cliente)" error={fields.notes}>
        <Textarea id="appt-notes" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </FormField>
      <p className="text-xs text-muted-foreground">Las horas son de la zona de la organización ({tz}).</p>
      {unknownError && <Alert>{mutation.error!.message}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" disabled={mutation.isPending}>
          {editing ? 'Guardar cambios' : 'Agendar cita'}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
