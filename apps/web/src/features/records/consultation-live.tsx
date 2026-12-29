import { type Consultation, type ConsultationLogKind, CONSULTATION_TYPES } from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CalendarCheck,
  ClipboardList,
  Dumbbell,
  FileText,
  Flag,
  type LucideIcon,
  Ruler,
  ShieldCheck,
  Stethoscope,
  UserCheck,
  Utensils,
  Camera,
  MessageSquareText,
} from 'lucide-react';
import { celebrate } from '@/components/form/celebrate';
import { Loading } from '@/components/loading';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { recordKeys, useConsultationRecord, useConsultations } from './queries';
import { confirmDialog } from '@/components/confirm-dialog';

/** Pregunta antes de finalizar una consulta (D158): se usa en la ficha, en Consultas y en el aviso. */
export function confirmFinishConsultation() {
  return confirmDialog({
    title: '¿Finalizar la consulta?',
    description: 'Al finalizarla queda su registro y ya no se puede editar.',
    confirmLabel: 'Finalizar consulta',
    icon: Flag,
  });
}


/** La consulta abierta más reciente del cliente, si hay (D157). */
export function useOpenConsultation(clientId: string, enabled = true): Consultation | null {
  const list = useConsultations(clientId, enabled);
  return list.data?.pages[0]?.items.find((c) => !c.closedAt) ?? null;
}

/** Finalizar la consulta: queda cerrada, con su registro y su bitácora (D157). */
export function useFinishConsultation(clientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<Consultation>(`/clients/${clientId}/consultations/${id}/close`, { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: recordKeys.consultations(clientId) });
      void qc.invalidateQueries({ queryKey: recordKeys.consultationLinks });
      void qc.invalidateQueries({ queryKey: ['clients', 'onboarding', clientId] });
      celebrate({ title: 'Consulta finalizada', description: 'Quedó su registro con todo lo que se hizo.', big: true });
    },
  });
}

/**
 * Aviso de consulta en curso en la ficha (D157): de qué es, desde cuándo, y los
 * botones para verla o finalizarla.
 */
export function OpenConsultationBar({
  clientId,
  consultation: c,
  onView,
  editable,
}: {
  clientId: string;
  consultation: Consultation;
  onView: () => void;
  editable: boolean;
}) {
  const finish = useFinishConsultation(clientId);
  return (
    <section aria-label="Consulta en curso" className="animate-enter flex flex-wrap items-center gap-3 rounded-xl border border-primary/30 bg-secondary/60 px-4 py-3 shadow-sm">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-card text-primary ring-1 ring-primary/20">
        <Stethoscope aria-hidden className="size-5" />
      </span>
      <div className="min-w-[12rem] flex-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">Consulta en curso</p>
        <p className="text-sm">
          <span className="font-semibold">{CONSULTATION_TYPES[c.consultationType]}</span> · desde el {formatDateTime(c.occurredAt)} · {c.professionalName}
        </p>
      </div>
      <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto">
        <Button size="sm" variant="outline" onClick={onView}>
          Ver consulta
        </Button>
        {editable && (
          <Button
            size="sm"
            disabled={finish.isPending}
            onClick={async () => {
              if (await confirmFinishConsultation()) finish.mutate(c.id);
            }}
          >
            <Flag aria-hidden className="size-4" />
            {finish.isPending ? 'Finalizando…' : 'Finalizar consulta'}
          </Button>
        )}
      </div>
      {finish.error && <Alert className="w-full">{finish.error.message}</Alert>}
    </section>
  );
}

const KIND_LOOK: Record<ConsultationLogKind, { icon: LucideIcon; tone: string }> = {
  consultation: { icon: Stethoscope, tone: 'bg-secondary text-primary' },
  measurement: { icon: Ruler, tone: 'bg-info-soft text-info-soft-foreground' },
  meal_plan: { icon: Utensils, tone: 'bg-accent-soft text-accent-soft-foreground' },
  routine: { icon: Dumbbell, tone: 'bg-attention-soft text-attention-soft-foreground' },
  record: { icon: ClipboardList, tone: 'bg-violet-soft text-violet-soft-foreground' },
  consent: { icon: ShieldCheck, tone: 'bg-muted text-muted-foreground' },
  document: { icon: FileText, tone: 'bg-muted text-muted-foreground' },
  appointment: { icon: CalendarCheck, tone: 'bg-warning-soft text-warning-soft-foreground' },
  client: { icon: UserCheck, tone: 'bg-secondary text-primary' },
  questionnaire: { icon: MessageSquareText, tone: 'bg-info-soft text-info-soft-foreground' },
  photo: { icon: Camera, tone: 'bg-muted text-muted-foreground' },
};

const timeFmt = new Intl.DateTimeFormat('es-CR', { hour: 'numeric', minute: '2-digit' });

/**
 * Registro de la consulta (D157): lo que se hizo, contado de la bitácora, y la
 * bitácora con cada paso, su hora y quién lo hizo.
 */
export function ConsultationRecordView({ clientId, consultationId }: { clientId: string; consultationId: string }) {
  const rec = useConsultationRecord(clientId, consultationId);
  if (rec.isPending) return <Loading />;
  if (rec.error) return <Alert>{rec.error.message}</Alert>;
  const { summary, log, open } = rec.data;
  const done: Array<[string, boolean]> = [
    [summary.measurements === 1 ? 'Mediciones registradas' : `${summary.measurements} mediciones registradas`, summary.measurements > 0],
    ['Plan alimenticio publicado', summary.mealPlanPublished],
    ['Rutina publicada', summary.routinePublished],
    [summary.recordChanges === 1 ? '1 cambio en el expediente' : `${summary.recordChanges} cambios en el expediente`, summary.recordChanges > 0],
    [summary.appointmentsBooked === 1 ? 'Cita agendada' : `${summary.appointmentsBooked} citas agendadas`, summary.appointmentsBooked > 0],
  ];
  const chips = done.filter(([, v]) => v).map(([label]) => label);

  return (
    <div className="space-y-4 rounded-xl border bg-muted/30 p-4">
      <div>
        <p className="text-sm font-semibold">{open ? 'Lo hecho hasta ahora' : 'Registro de la consulta'}</p>
        {chips.length === 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">
            {open ? 'Todavía no hay cambios en el expediente, las mediciones, el plan ni la rutina.' : 'En esta consulta no se registraron cambios en el expediente, las mediciones, el plan ni la rutina.'}
          </p>
        ) : (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {chips.map((label) => (
              <li key={label} className="rounded-full bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent-soft-foreground">
                {label}
              </li>
            ))}
          </ul>
        )}
      </div>
      {log.length > 0 && (
        <div>
          <p className="text-sm font-semibold">Bitácora</p>
          <ol className="mt-2 space-y-0" aria-label="Bitácora de la consulta">
            {log.map((e, i) => {
              const look = KIND_LOOK[e.kind];
              return (
                <li key={`${e.at}-${i}`} className="relative flex gap-3 pb-3 last:pb-0">
                  {i < log.length - 1 && <span aria-hidden className="absolute left-4 top-8 h-[calc(100%-2rem)] w-px bg-border" />}
                  <span className={cn('relative flex size-8 shrink-0 items-center justify-center rounded-lg', look.tone)}>
                    <look.icon aria-hidden className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1 pt-0.5">
                    <p className="text-sm font-medium">
                      {e.label}
                      {e.times > 1 && <span className="text-muted-foreground"> ({e.times} veces)</span>}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {timeFmt.format(new Date(e.at))} · {e.actorName}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}
