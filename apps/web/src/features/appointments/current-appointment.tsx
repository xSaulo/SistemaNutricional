import { type Appointment, type Consultation, CONSULTATION_TYPES, type ConsultationLink, dateInZone } from '@sn/shared';
import { CalendarClock, Stethoscope } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConsultationLinks, useConsultations } from '@/features/records/queries';
import { consultationUrl, StatusBadge } from './appointment-item';
import { formatTime, formatWhen } from './format';
import { useAgendaOptions, useAppointmentStatus, useClientAppointments } from './queries';

export type CurrentAppointment = {
  /** La cita abierta más cercana del cliente (pedida o confirmada, aunque ya haya empezado). */
  appointment: Appointment;
  timeZone: string;
  /** Es de hoy o ya empezó: su consulta se puede iniciar (D157). */
  startable: boolean;
  inProgress: boolean;
  /** La maneja quien mira: puede confirmarla e iniciar su consulta. */
  manageable: boolean;
  link: ConsultationLink | null;
};

/**
 * La cita vigente del cliente (D161): la que pidió por el portal o le agendó el
 * equipo, la más cercana que no ha terminado.
 */
export function useCurrentAppointment(clientId: string, enabled: boolean): CurrentAppointment | null {
  const options = useAgendaOptions(enabled);
  const list = useClientAppointments(clientId, enabled);
  const appointment = list.data?.pages[0]?.upcoming[0] ?? null;
  const links = useConsultationLinks(appointment ? [appointment.id] : [], enabled && !!appointment);
  if (!appointment || !options.data) return null;
  const timeZone = options.data.timezone;
  const now = new Date();
  const started = Date.parse(appointment.startsAt) <= now.getTime();
  return {
    appointment,
    timeZone,
    startable: started || dateInZone(timeZone, new Date(appointment.startsAt)) === dateInZone(timeZone, now),
    inProgress: started && Date.parse(appointment.endsAt) > now.getTime(),
    manageable: options.data.professionals.some((p) => p.membershipId === appointment.membershipId),
    link: links.data?.get(appointment.id) ?? null,
  };
}

/** Cómo se dice cuándo es: «hoy, 1:00 p. m. a 2:00 p. m.» o el día completo. */
export function appointmentWhen(c: Pick<CurrentAppointment, 'appointment' | 'timeZone'>): string {
  const { appointment: a, timeZone } = c;
  const today = dateInZone(timeZone, new Date(a.startsAt)) === dateInZone(timeZone);
  return today ? `Hoy, ${formatTime(a.startsAt, timeZone)} a ${formatTime(a.endsAt, timeZone)}` : formatWhen(a.startsAt, timeZone);
}

/**
 * Cita vigente arriba en la ficha (D161): cuándo es, con quién, si la pidió
 * por el portal y los botones para iniciar la consulta o confirmarla.
 */
export function CurrentAppointmentBar({ current, canConsult, onSeeAll }: { current: CurrentAppointment; canConsult: boolean; onSeeAll: () => void }) {
  const navigate = useNavigate();
  const status = useAppointmentStatus();
  const { appointment: a, startable, inProgress, manageable, link } = current;
  // Con la consulta ya iniciada, el aviso «Consulta en curso» lleva los botones.
  if (link) return null;
  const requested = a.status === 'requested';
  return (
    <section aria-label="Cita vigente" className="animate-enter flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-sm">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-warning-soft text-warning-soft-foreground">
        <CalendarClock aria-hidden className="size-5" />
      </span>
      <div className="min-w-[12rem] flex-1">
        <p className="flex flex-wrap items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary">
          Cita vigente
          {inProgress && <Badge tone="success">Ahora</Badge>}
          <StatusBadge status={a.status} />
        </p>
        <p className="text-sm">
          <span className="font-semibold">{appointmentWhen(current)}</span> · {a.professionalName}
          {a.requestedByClient && <span className="text-muted-foreground"> · la pidió en el portal</span>}
        </p>
      </div>
      <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto">
        {manageable && canConsult && startable && (
          <Button size="sm" onClick={() => navigate(consultationUrl(a))}>
            <Stethoscope aria-hidden className="size-4" />
            Iniciar consulta
          </Button>
        )}
        {manageable && requested && !inProgress && Date.parse(a.startsAt) > Date.now() && (
          <Button
            size="sm"
            variant={startable && canConsult ? 'outline' : 'default'}
            disabled={status.isPending}
            onClick={() => status.mutate({ id: a.id, body: { action: 'confirm', reason: null } })}
          >
            Confirmar
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={onSeeAll}>
          Ver citas
        </Button>
      </div>
      {status.error && <Alert className="w-full">{status.error.message}</Alert>}
    </section>
  );
}

/** Tarjeta de la consulta de hoy en el tablero del arranque (D161). */
export type VisitCard = {
  state: 'todo' | 'doing' | 'done';
  title: string;
  note: string;
  primary?: { label: string; run: () => void };
  secondary?: { label: string; run: () => void; pending?: boolean };
};

/**
 * Dónde va la consulta de hoy en el tablero: «Por hacer» con su cita,
 * «En curso» mientras está abierta y «Listo» al finalizarla.
 */
export function useVisitCard({
  clientId,
  current,
  open,
  canConsult,
  onOpenConsultation,
  onFinish,
  finishing,
}: {
  clientId: string;
  current: CurrentAppointment | null;
  open: Consultation | null;
  canConsult: boolean;
  onOpenConsultation: (id: string) => void;
  onFinish: (c: Consultation) => void;
  finishing: boolean;
}): VisitCard | null {
  const navigate = useNavigate();
  const list = useConsultations(clientId, canConsult);
  const timeZone = current?.timeZone;
  if (open) {
    return {
      state: 'doing',
      title: 'Consulta en curso',
      note: `${CONSULTATION_TYPES[open.consultationType]} con ${open.professionalName}. Al terminar, finalizala para guardar su registro.`,
      primary: { label: 'Continuar consulta', run: () => onOpenConsultation(open.id) },
      secondary: canConsult ? { label: 'Finalizar consulta', run: () => onFinish(open), pending: finishing } : undefined,
    };
  }
  if (current && current.startable && !current.link && current.manageable && canConsult) {
    const a = current.appointment;
    return {
      state: 'todo',
      title: 'Consulta de hoy',
      note: `${appointmentWhen(current)} con ${a.professionalName}${a.requestedByClient ? ', la pidió en el portal' : ''}.`,
      primary: { label: 'Iniciar consulta', run: () => navigate(consultationUrl(a)) },
    };
  }
  const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = dateInZone(zone);
  const finished = list.data?.pages[0]?.items.find((c) => c.closedAt && dateInZone(zone, new Date(c.closedAt)) === today);
  if (finished) {
    return {
      state: 'done',
      title: 'Consulta de hoy',
      note: `${CONSULTATION_TYPES[finished.consultationType]} finalizada a las ${formatTime(finished.closedAt!, zone)}.`,
      primary: { label: 'Ver registro', run: () => onOpenConsultation(finished.id) },
    };
  }
  return null;
}
