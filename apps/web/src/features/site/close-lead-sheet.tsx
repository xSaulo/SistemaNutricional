import {
  addDaysIso,
  APPOINTMENT_MODE_LABELS,
  APPOINTMENT_MODES,
  APPOINTMENT_RULES,
  type AgendaOptions,
  type AppointmentMode,
  bookingDuration,
  dateInZone,
  type Lead,
  leadConvertSchema,
  type Slot,
  splitFullName,
  zonedDateTimeToUtc,
} from '@sn/shared';
import { CalendarCheck, CalendarDays, Clock, Handshake, MapPin, Stethoscope, UserRound, Video } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useNavigate } from 'react-router';
import { FormField } from '@/components/form-field';
import { celebrate } from '@/components/form/celebrate';
import { ChoiceTiles } from '@/components/form/choices';
import { FormSheet, type SheetStep } from '@/components/form/form-sheet';
import { Alert } from '@/components/ui/alert';
import { Initials } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { dayOf, formatDay, formatTime } from '@/features/appointments/format';
import { SlotCalendar } from '@/features/appointments/slot-calendar';
import { fieldErrorsOf } from '@/lib/api';
import { cn } from '@/lib/cn';
import { zodFieldErrors } from '@/lib/zod-errors';
import { useConvertLead, useTeamSlots } from './queries';
import { EmptyState } from '@/components/empty-state';
import { CalendarX } from 'lucide-react';

const SPECIALTY_LABELS: Record<string, string> = { nutrition: 'Nutrición', training: 'Entrenamiento' };

/**
 * Cerrar con un interesado (D154): la negociación ya se dio y va a tener cita.
 * En una sola hoja se revisan sus datos, se elige con quién, el día y la hora
 * libres del horario de esa persona (D146) y se confirma. El cliente queda
 * como prospecto hasta su primera consulta y la cita, confirmada. Sin permiso
 * de agenda (o sin nadie que atienda) solo se crea el cliente.
 */
export function CloseLeadSheet({ lead, options, onClose }: { lead: Lead; options: AgendaOptions | null; onClose: () => void }) {
  const navigate = useNavigate();
  const convert = useConvertLead();
  const tz = options?.timezone ?? 'America/Costa_Rica';
  const pros = options?.professionals ?? [];
  const booking = pros.length > 0;

  const [name, setName] = useState(splitFullName(lead.fullName));
  const [email, setEmail] = useState(lead.email ?? '');
  const [phone, setPhone] = useState(lead.phone ?? '');
  const firstWithSchedule = pros.find((p) => p.hasAvailability) ?? pros[0];
  const [membershipId, setMembershipId] = useState(
    pros.find((p) => p.membershipId === options?.ownMembershipId && p.hasAvailability)?.membershipId ?? firstWithSchedule?.membershipId ?? '',
  );
  const services = options?.services ?? [];
  const [serviceId, setServiceId] = useState(services.some((s) => s.id === lead.serviceId) ? lead.serviceId! : '');
  const [slot, setSlot] = useState<Slot | null>(null);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [mode, setMode] = useState<AppointmentMode>('in_person');
  const [location, setLocation] = useState('');
  const [meetingUrl, setMeetingUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [local, setLocal] = useState<Record<string, string>>({});

  const pro = pros.find((p) => p.membershipId === membershipId);
  const service = services.find((s) => s.id === serviceId);
  const today = dateInZone(tz, new Date());
  const lastDay = addDaysIso(today, APPOINTMENT_RULES.maxDaysAhead);
  const slots = useTeamSlots(booking && pro?.hasAvailability ? { membershipId, serviceId, from: today, to: lastDay } : null);
  const duration = slots.data?.durationMin ?? bookingDuration(pro?.appointmentMinutes, service?.durationMin);

  // Con horario se elige un espacio libre; sin horario, el día y la hora a mano.
  const manual = !!pro && !pro.hasAvailability;
  const startsAt = manual ? (date && time ? zonedDateTimeToUtc(date, time, tz).toISOString() : null) : (slot?.startsAt ?? null);
  const endsAt = startsAt ? new Date(Date.parse(startsAt) + duration * 60_000).toISOString() : null;

  const server = fieldErrorsOf(convert.error);
  const errors = { ...server, ...local };
  const apptError = Object.keys(server).some((k) => k.startsWith('appointment.'));
  const generalError = convert.error && !Object.keys(server).length ? convert.error.message : null;

  const choosePro = (id: string) => {
    setMembershipId(id);
    setSlot(null);
  };
  const chooseService = (id: string) => {
    setServiceId(id);
    setSlot(null);
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    const appointment =
      booking && startsAt
        ? {
            membershipId,
            serviceId: serviceId || null,
            startsAt,
            mode,
            location: mode === 'in_person' ? location : null,
            meetingUrl: mode === 'online' ? meetingUrl : null,
            notes,
          }
        : null;
    const parsed = leadConvertSchema.safeParse({ ...name, email, phone, appointment });
    const next: Record<string, string> = parsed.success ? {} : zodFieldErrors(parsed.error);
    if (booking && !startsAt) next.when = manual ? 'Escribí el día y la hora.' : 'Elegí un día y una hora.';
    setLocal(next);
    if (!parsed.success || Object.keys(next).length) return;
    convert.mutate(
      { id: lead.id, body: parsed.data },
      {
        onSuccess: ({ client, appointment: appt }) => {
          celebrate({
            title: `¡${client.firstName} ya es cliente!`,
            description: appt
              ? `Primera cita: ${formatDay(dayOf(appt.startsAt, tz), tz)}, ${formatTime(appt.startsAt, tz)}, con ${appt.professionalName}.`
              : 'Quedó como prospecto, listo para su primera consulta.',
            big: true,
          });
          onClose();
          navigate(`/app/clientes/${client.id}`);
        },
        onError: () => {
          setSlot(null);
          void slots.refetch();
        },
      },
    );
  }

  const dataStep: SheetStep = {
    key: 'datos',
    title: 'Sus datos',
    icon: UserRound,
    done: !!name.firstName.trim() && !!name.lastName.trim(),
    hasError: !!(errors.firstName || errors.lastName || errors.email || errors.phone),
    content: (
      <>
        <p className="text-sm text-muted-foreground">Vienen de la solicitud. Revisá cómo se reparte el nombre.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="close-fn" label="Nombre" error={errors.firstName}>
            <Input id="close-fn" maxLength={80} value={name.firstName} onChange={(e) => setName((n) => ({ ...n, firstName: e.target.value }))} />
          </FormField>
          <FormField id="close-ln" label="Apellidos" error={errors.lastName}>
            <Input id="close-ln" maxLength={80} value={name.lastName} onChange={(e) => setName((n) => ({ ...n, lastName: e.target.value }))} />
          </FormField>
          <FormField id="close-email" label="Correo" error={errors.email}>
            <Input id="close-email" type="email" inputMode="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} />
          </FormField>
          <FormField id="close-phone" label="Teléfono" error={errors.phone}>
            <Input id="close-phone" type="tel" inputMode="tel" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} />
          </FormField>
        </div>
        {lead.message && <p className="whitespace-pre-line rounded-lg bg-muted px-4 py-3 text-sm">{lead.message}</p>}
      </>
    ),
  };

  if (!booking) {
    return (
      <FormSheet
        onClose={onClose}
        onSubmit={submit}
        icon={Handshake}
        eyebrow="Interesados"
        title="Pasar a cliente"
        description={`${lead.fullName} queda en tus clientes como prospecto.`}
        steps={[dataStep]}
        pending={convert.isPending}
        error={generalError}
        submitLabel="Crear cliente"
      />
    );
  }

  const whenStep: SheetStep = {
    key: 'cita',
    title: 'Su cita',
    icon: CalendarDays,
    done: !!startsAt,
    hasError: !!errors.when || apptError,
    content: (
      <>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Con quién</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {pros.map((p) => {
              const selected = p.membershipId === membershipId;
              return (
                <button
                  key={p.membershipId}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => choosePro(p.membershipId)}
                  className={cn('flex items-center gap-3 rounded-xl border p-3 text-left transition-colors', selected ? 'border-primary bg-ink ring-1 ring-primary' : 'hover:bg-muted')}
                >
                  <Initials name={p.name} className={selected ? 'bg-primary text-primary-foreground' : undefined} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{p.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {p.hasAvailability
                        ? [p.specialtyCode ? SPECIALTY_LABELS[p.specialtyCode] : null, p.appointmentMinutes ? `Citas de ${p.appointmentMinutes} min` : null].filter(Boolean).join(' · ') ||
                          'Con horario de atención'
                        : 'Sin horario de atención'}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>
        {services.length > 0 && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Servicio</legend>
            <div className="flex flex-wrap gap-2">
              {[{ id: '', name: 'Sin servicio', durationMin: null }, ...services].map((s) => (
                <button
                  key={s.id || 'none'}
                  type="button"
                  aria-pressed={s.id === serviceId}
                  onClick={() => chooseService(s.id)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors',
                    s.id === serviceId ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted',
                  )}
                >
                  {s.id && <Stethoscope className="size-3.5" aria-hidden />}
                  {s.name}
                </button>
              ))}
            </div>
          </fieldset>
        )}
        {errors.when && <Alert>{errors.when}</Alert>}
        {manual ? (
          <div className="space-y-3">
            <p className="rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground">
              {pro!.name} todavía no tiene horario de atención. Escribí el día y la hora, o ponele su horario en Agenda › Horario de atención.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="close-date" label="Día" error={errors['appointment.startsAt']}>
                <Input id="close-date" type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} />
              </FormField>
              <FormField id="close-time" label="Hora">
                <Input id="close-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
              </FormField>
            </div>
          </div>
        ) : slots.isPending ? (
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_11rem]">
            <div className="skeleton h-64 rounded-lg" />
            <div className="skeleton h-64 rounded-lg" />
          </div>
        ) : slots.error ? (
          <Alert>{slots.error.message}</Alert>
        ) : (slots.data?.slots.length ?? 0) === 0 ? (
          <EmptyState
            compact
            icon={CalendarX}
            title="Sin espacios libres"
            description={`${pro?.name ?? 'Esa persona'} no tiene espacios libres en los próximos ${APPOINTMENT_RULES.maxDaysAhead} días. Probá con otra persona.`}
          />
        ) : (
          <SlotCalendar
            key={`${membershipId}-${serviceId}`}
            slots={slots.data!.slots}
            timeZone={tz}
            today={today}
            lastDay={lastDay}
            durationMin={duration}
            selected={slot}
            onSelect={setSlot}
          />
        )}
      </>
    ),
  };

  const confirmStep: SheetStep = {
    key: 'confirmar',
    title: 'Confirmar',
    icon: CalendarCheck,
    done: !!startsAt,
    hasError: !!(errors['appointment.location'] || errors['appointment.meetingUrl'] || errors['appointment.notes']),
    content: (
      <>
        <div className="rounded-xl border bg-ink p-4 text-ink-foreground">
          <div className="flex items-center gap-3">
            <Initials name={`${name.firstName} ${name.lastName}`} className="bg-primary text-primary-foreground" />
            <div className="min-w-0">
              <p className="font-semibold">
                {name.firstName} {name.lastName}
              </p>
              <p className="text-sm text-ink-muted">Pasa a cliente como prospecto hasta su primera consulta</p>
            </div>
          </div>
          {startsAt && endsAt ? (
            <ul className="mt-4 space-y-2 text-sm">
              <li className="flex items-center gap-2">
                <UserRound className="size-4 shrink-0 text-ink-muted" aria-hidden /> {pro?.name}
                {service ? ` · ${service.name}` : ''}
              </li>
              <li className="flex items-center gap-2">
                <CalendarDays className="size-4 shrink-0 text-ink-muted" aria-hidden /> {formatDay(dayOf(startsAt, tz), tz)}
              </li>
              <li className="flex items-center gap-2">
                <Clock className="size-4 shrink-0 text-ink-muted" aria-hidden />
                {formatTime(startsAt, tz)} a {formatTime(endsAt, tz)} ({duration} min)
              </li>
            </ul>
          ) : (
            <p className="mt-4 text-sm text-ink-muted">Falta elegir el día y la hora de la cita.</p>
          )}
        </div>
        <FormField id="close-mode" label="Modalidad" group>
          <ChoiceTiles
            name="close-mode"
            size="sm"
            columns="grid-cols-2"
            options={APPOINTMENT_MODES.map((m) => ({
              value: m,
              label: APPOINTMENT_MODE_LABELS[m],
              icon: m === 'online' ? Video : MapPin,
              tone: m === 'online' ? 'bg-info-soft text-info-soft-foreground' : 'bg-secondary text-primary',
            }))}
            value={mode}
            onChange={setMode}
          />
        </FormField>
        {mode === 'in_person' ? (
          <FormField id="close-location" label="Lugar (opcional)" error={errors['appointment.location']}>
            <Input id="close-location" maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Por ejemplo: consultorio 2" />
          </FormField>
        ) : (
          <FormField id="close-url" label="Enlace de la videollamada (opcional)" error={errors['appointment.meetingUrl']}>
            <Input id="close-url" type="url" placeholder="https://" maxLength={500} value={meetingUrl} onChange={(e) => setMeetingUrl(e.target.value)} />
          </FormField>
        )}
        <FormField id="close-notes" label="Notas de la cita (opcional)" error={errors['appointment.notes']}>
          <Textarea id="close-notes" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </FormField>
        <p className="text-xs text-muted-foreground">La cita queda confirmada. El acceso al portal se lo das después desde su ficha.</p>
      </>
    ),
  };

  return (
    <FormSheet
      onClose={onClose}
      onSubmit={submit}
      icon={Handshake}
      eyebrow="Interesados"
      title="Cerrar y agendar"
      description={`${lead.fullName} pasa a cliente con su primera cita confirmada.`}
      steps={[dataStep, whenStep, confirmStep]}
      pending={convert.isPending}
      error={generalError}
      submitLabel="Cerrar y agendar"
      submitIcon={CalendarCheck}
      submitDisabled={!startsAt}
      wide
    />
  );
}
