import { type Appointment, APPOINTMENT_MODE_LABELS, APPOINTMENT_STATUS_LABELS, type AppointmentAction } from '@sn/shared';
import { useState } from 'react';
import { Link } from 'react-router';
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
}: {
  a: Appointment;
  timeZone: string;
  show: 'client' | 'professional' | 'both';
  manageable: boolean;
  onEdit?: (a: Appointment) => void;
  withDate?: boolean;
}) {
  const status = useAppointmentStatus();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const started = new Date(a.startsAt).getTime() <= Date.now();
  const open = a.status === 'requested' || a.status === 'confirmed';
  const act = (action: AppointmentAction, r: string | null = null) => status.mutate({ id: a.id, body: { action, reason: r } }, { onSuccess: () => setCancelling(false) });

  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <p
          className={`w-32 shrink-0 rounded-xl px-3 py-2 text-sm font-semibold tabular-nums ${a.status === 'cancelled' || a.status === 'no_show' ? 'bg-muted text-muted-foreground line-through' : 'bg-secondary text-secondary-foreground'}`}
        >
          {withDate ? formatWhen(a.startsAt, timeZone) : `${formatTime(a.startsAt, timeZone)} a ${formatTime(a.endsAt, timeZone)}`}
        </p>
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
        <StatusBadge status={a.status} />
      </div>
      {manageable && (
        <div className="flex flex-wrap gap-2 sm:pl-35">
          {a.status === 'requested' && !started && (
            <Button size="sm" disabled={status.isPending} onClick={() => act('confirm')}>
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
          {(a.status === 'confirmed' || a.status === 'completed' || a.status === 'no_show') && started && (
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
          className="flex flex-wrap items-center gap-2 sm:pl-35"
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
