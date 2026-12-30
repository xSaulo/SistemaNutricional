import { type Appointment, APPOINTMENT_MODE_LABELS, APPOINTMENT_STATUS_LABELS, type AppointmentAction, type ConsultationLink, dateInZone } from '@sn/shared';
import { Stethoscope } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatTime, formatWhen } from './format';
import { useAppointmentStatus } from './queries';

const STATUS_TONE: Record<Appointment['status'], 'neutral' | 'primary' | 'accent' | 'danger'> = {
  requested: 'accent',
  confirmed: 'primary',
  cancelled: 'danger',
  completed: 'neutral',
  no_show: 'danger',
};

export function StatusBadge({ status }: { status: Appointment['status'] }) {
  return <Badge tone={STATUS_TONE[status]}>{APPOINTMENT_STATUS_LABELS[status]}</Badge>;
}

/**
 * Cuándo es la cita, en un cuadro a la izquierda (D172): con fecha, el día de la
 * semana, el número y el mes arriba y la hora abajo; sin fecha, la hora de inicio
 * grande y la de fin chica. El color sigue el estado (por confirmar en ámbar,
 * cancelada o no se presentó en gris tachado).
 */
function WhenTile({ a, timeZone, withDate }: { a: Appointment; timeZone: string; withDate: boolean }) {
  const off = a.status === 'cancelled' || a.status === 'no_show';
  const tone = off
    ? 'bg-muted text-muted-foreground'
    : a.status === 'requested'
      ? 'bg-warning-soft text-warning-soft-foreground'
      : a.status === 'completed'
        ? 'bg-muted text-foreground'
        : 'bg-secondary text-secondary-foreground';
  const d = new Date(a.startsAt);
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-CR', { ...o, timeZone }).format(d).replace('.', '');
  return (
    <div className={`flex w-36 shrink-0 items-center gap-2.5 rounded-xl px-2.5 py-2 tabular-nums ${tone}`}>
      <span className="sr-only">{formatWhen(a.startsAt, timeZone)}</span>
      {withDate && (
        <span aria-hidden className="flex w-10 shrink-0 flex-col items-center rounded-lg bg-card/70 py-1 leading-none">
          <span className="text-[10px] font-bold uppercase">{part({ weekday: 'short' })}</span>
          <span className="font-display text-lg font-bold">{part({ day: 'numeric' })}</span>
          <span className="text-[10px] font-semibold">{part({ month: 'short' })}</span>
        </span>
      )}
      <span aria-hidden className={`min-w-0 leading-tight ${off ? 'line-through' : ''}`}>
        <span className="block text-sm font-bold">{formatTime(a.startsAt, timeZone)}</span>
        <span className="block text-xs opacity-75">a {formatTime(a.endsAt, timeZone)}</span>
      </span>
    </div>
  );
}

/** Dónde se inicia o se sigue la consulta de una cita (D157): la pestaña Consultas de la ficha. */
export const consultationUrl = (a: Pick<Appointment, 'id' | 'clientId'>) => `/app/clientes/${a.clientId}?seccion=consultas&cita=${a.id}`;

/** Dónde es la cita: presencial con lugar o en línea con enlace. */
export function AppointmentPlace({ a }: { a: Appointment }) {
  if (a.mode === 'online') {
    return a.meetingUrl ? (
      <a href={a.meetingUrl} target="_blank" rel="noreferrer" className="text-primary underline-offset-4 hover:underline">
        En línea (abrir enlace)
      </a>
    ) : (
      <span>En línea</span>
    );
  }
  return <span>{a.location ? `${APPOINTMENT_MODE_LABELS.in_person}, ${a.location}` : APPOINTMENT_MODE_LABELS.in_person}</span>;
}

/**
 * Una cita para el equipo, con las acciones que tocan según su estado.
 * `show` elige qué nombre se ve (en la agenda, el cliente; en la ficha, el profesional).
 */
export function AppointmentItem({
  a,
  timeZone,
  show,
  manageable,
  onEdit,
  withDate = false,
  consultation,
}: {
  a: Appointment;
  timeZone: string;
  show: 'client' | 'professional' | 'both';
  manageable: boolean;
  onEdit?: (a: Appointment) => void;
  withDate?: boolean;
  /**
   * Consulta desde la cita (D157): `undefined` = no se ofrece (sin permiso);
   * `null` = la cita no tiene consulta todavía.
   */
  consultation?: ConsultationLink | null;
}) {
  const navigate = useNavigate();
  const status = useAppointmentStatus();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const started = new Date(a.startsAt).getTime() <= Date.now();
  const open = a.status === 'requested' || a.status === 'confirmed';
  const now = new Date();
  const inProgress = open && started && new Date(a.endsAt).getTime() > now.getTime();
  const today = dateInZone(timeZone, new Date(a.startsAt)) === dateInZone(timeZone, now);
  // La consulta del día se inicia desde la cita: hoy o ya empezada (D157).
  const canStart = consultation === null && open && (today || started);
  const canContinue = !!consultation && !consultation.closedAt;
  const act = (action: AppointmentAction, r: string | null = null) => status.mutate({ id: a.id, body: { action, reason: r } }, { onSuccess: () => setCancelling(false) });

  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <WhenTile a={a} timeZone={timeZone} withDate={withDate} />
        <div className="min-w-0 flex-1 space-y-0.5 pt-1">
          <p className="font-semibold">
            {show !== 'professional' && (
              <Link to={`/app/clientes/${a.clientId}?seccion=citas`} className="hover:underline">
                {a.clientName}
              </Link>
            )}
            {show === 'both' && ' · '}
            {show !== 'client' && a.professionalName}
          </p>
          <p className="text-sm text-muted-foreground">
            {a.serviceName ?? 'Cita'} · <AppointmentPlace a={a} />
            {a.requestedByClient && ' · la pidió en el portal'}
          </p>
          {a.notes && <p className="text-sm">{a.notes}</p>}
          {a.cancelledReason && <p className="text-sm text-muted-foreground">Motivo: {a.cancelledReason}</p>}
        </div>
        <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
          {inProgress && <Badge tone="success">Ahora</Badge>}
          <StatusBadge status={a.status} />
        </div>
      </div>
      {manageable && (
        <div className="flex flex-wrap gap-2 sm:pl-39">
          {(canStart || canContinue) && (
            <Button size="sm" onClick={() => navigate(consultationUrl(a))}>
              <Stethoscope aria-hidden className="size-4" />
              {canStart ? 'Iniciar consulta' : 'Continuar consulta'}
            </Button>
          )}
          {consultation?.closedAt && (
            <Button size="sm" variant="outline" onClick={() => navigate(consultationUrl(a))}>
              Ver consulta
            </Button>
          )}
          {a.status === 'requested' && !started && (
            <Button size="sm" variant={canStart ? 'outline' : 'default'} disabled={status.isPending} onClick={() => act('confirm')}>
              Confirmar
            </Button>
          )}
          {open && onEdit && (
            <Button size="sm" variant="outline" disabled={status.isPending} onClick={() => onEdit(a)}>
              Cambiar
            </Button>
          )}
          {open && !cancelling && (
            <Button size="sm" variant="ghost" disabled={status.isPending} onClick={() => setCancelling(true)}>
              {a.status === 'requested' ? 'Rechazar' : 'Cancelar'}
            </Button>
          )}
          {(a.status === 'confirmed' || a.status === 'completed' || a.status === 'no_show') && started && !consultation && (
            <>
              {a.status !== 'completed' && (
                <Button size="sm" variant="outline" disabled={status.isPending} onClick={() => act('complete')}>
                  Atendida
                </Button>
              )}
              {a.status !== 'no_show' && (
                <Button size="sm" variant="ghost" disabled={status.isPending} onClick={() => act('no_show')}>
                  No se presentó
                </Button>
              )}
            </>
          )}
        </div>
      )}
      {cancelling && (
        <form
          className="flex flex-wrap items-center gap-2 sm:pl-39"
          onSubmit={(e) => {
            e.preventDefault();
            act('cancel', reason.trim() || null);
          }}
        >
          <Input
            aria-label="Motivo (lo ve el cliente)"
            placeholder="Motivo (opcional, lo ve el cliente)"
            className="max-w-sm"
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <Button size="sm" type="submit" disabled={status.isPending}>
            {a.status === 'requested' ? 'Rechazar solicitud' : 'Cancelar cita'}
          </Button>
          <Button size="sm" type="button" variant="ghost" onClick={() => setCancelling(false)}>
            Volver
          </Button>
        </form>
      )}
      {status.error && <Alert>{status.error.message}</Alert>}
    </li>
  );
}
