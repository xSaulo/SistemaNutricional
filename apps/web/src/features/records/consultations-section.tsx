import { type Consultation, consultationInputSchema, type ConsultationType, CONSULTATION_TYPES, sentence, validateCustomFields } from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, ClipboardCheck, ListChecks, type LucideIcon, MessageSquareText, Plus, RefreshCw, Sparkles, Stethoscope } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/empty-state';
import { FormField } from '@/components/form-field';
import { celebrate } from '@/components/form/celebrate';
import { ChoiceTiles, NumberStepper } from '@/components/form/choices';
import { FormSheet, type SheetStep } from '@/components/form/form-sheet';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { CustomFieldInputs } from '@/features/clients/custom-field-inputs';
import { api, fieldErrorsOf } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDate, formatDateTime, fromLocalInput, toLocalInput } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { recordKeys, useConsultations, useCustomFieldsFor } from './queries';
import { Loading } from '@/components/loading';

const TYPE_LOOK: Record<ConsultationType, { icon: LucideIcon; tone: string }> = {
  initial: { icon: Sparkles, tone: 'bg-violet-soft text-violet-soft-foreground' },
  follow_up: { icon: RefreshCw, tone: 'bg-secondary text-secondary-foreground' },
  control: { icon: ClipboardCheck, tone: 'bg-info-soft text-info-soft-foreground' },
  other: { icon: MessageSquareText, tone: 'bg-muted text-muted-foreground' },
};

/** Historial de consultas, de la más reciente a la más antigua. */
export function ConsultationsSection({ clientId, editable }: { clientId: string; editable: boolean }) {
  const list = useConsultations(clientId);
  const [creating, setCreating] = useState(false);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Consultas</h2>
        {editable && (
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-4" aria-hidden />
            Nueva consulta
          </Button>
        )}
      </div>
      {creating && <ConsultationForm clientId={clientId} onDone={() => setCreating(false)} />}
      {list.error && <Alert>{list.error.message}</Alert>}
      {list.isPending && <Loading />}
      {list.isSuccess && items.length === 0 && (
        <EmptyState icon={Stethoscope} title="Todavía no hay consultas" description="Anotá cada consulta: lo que se habló, la evaluación y qué sigue." />
      )}
      {items.map((c) => (
        <ConsultationCard key={c.id} clientId={clientId} consultation={c} editable={editable} />
      ))}
      {list.hasNextPage && (
        <Button variant="outline" className="w-full" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
          {list.isFetchingNextPage ? 'Cargando…' : 'Ver consultas anteriores'}
        </Button>
      )}
    </div>
  );
}

function ConsultationCard({ clientId, consultation: c, editable }: { clientId: string; consultation: Consultation; editable: boolean }) {
  const qc = useQueryClient();
  const fields = useCustomFieldsFor('consultation');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const close = useMutation({
    mutationFn: () =>
      api<Consultation>(`/clients/${clientId}/consultations/${c.id}/close`, {
        method: 'POST',
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: recordKeys.consultations(clientId) }),
  });


  const sections: Array<[string, string | null]> = [
    ['Motivo', c.reason],
    ['Notas', c.notes],
    ['Evaluación', c.assessment],
    ['Plan e indicaciones', c.planNotes],
    ['Próxima cita', c.nextVisitOn ? formatDate(c.nextVisitOn) : null],
    ...(fields.data ?? [])
      .filter((f) => c.customFields[f.key] !== undefined && c.customFields[f.key] !== '')
      .map((f) => [f.label, `${String(c.customFields[f.key])}${f.unit ? ` ${f.unit}` : ''}`] as [string, string]),
  ];
  const filled = sections.filter(([, v]) => v);

  return (
    <>
    {editing && <ConsultationForm clientId={clientId} consultation={c} onDone={() => setEditing(false)} />}
    <Card className="animate-enter">
      <CardHeader className="pb-3">
        <button type="button" className="flex w-full flex-wrap items-center gap-2 text-left" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <CardTitle className="text-base">{CONSULTATION_TYPES[c.consultationType]}</CardTitle>
          <span className="text-sm text-muted-foreground">
            {formatDateTime(c.occurredAt)}
            {c.durationMin ? ` · ${c.durationMin} min` : ''} · {c.professionalName}
          </span>
          {c.closedAt ? <Badge>Cerrada</Badge> : <Badge tone="primary">Abierta</Badge>}
          <span className="ml-auto text-sm text-primary">{open ? 'Ocultar' : 'Ver'}</span>
        </button>
        {!open && c.reason && <p className="truncate text-sm text-muted-foreground">{c.reason}</p>}
      </CardHeader>
      {open && (
        <CardContent className="space-y-3">
          {close.error && <Alert>{close.error.message}</Alert>}
          {filled.length === 0 && <p className="text-sm text-muted-foreground">Sin notas.</p>}
          {filled.map(([label, value]) => (
            <div key={label}>
              <p className="text-sm text-muted-foreground">{label}</p>
              <p className="whitespace-pre-line break-words">{value}</p>
            </div>
          ))}
          {c.closedAt ? (
            <p className="text-xs text-muted-foreground">{sentence(`Cerrada el ${formatDateTime(c.closedAt)}`)} Ya no se puede editar.</p>
          ) : (
            editable && (
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                  Editar
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={close.isPending}
                  onClick={() => {
                    if (window.confirm('Al cerrar la consulta ya no se puede editar. ¿Cerrarla?')) close.mutate();
                  }}
                >
                  Cerrar consulta
                </Button>
              </div>
            )
          )}
        </CardContent>
      )}
    </Card>
    </>
  );
}

function ConsultationForm({ clientId, consultation, onDone }: { clientId: string; consultation?: Consultation; onDone: () => void }) {
  const qc = useQueryClient();
  const fields = useCustomFieldsFor('consultation');
  const [values, setValues] = useState({
    consultationType: (consultation?.consultationType ?? 'follow_up') as ConsultationType,
    occurredAt: toLocalInput(consultation ? new Date(consultation.occurredAt) : new Date()),
    durationMin: consultation?.durationMin != null ? String(consultation.durationMin) : '',
    reason: consultation?.reason ?? '',
    notes: consultation?.notes ?? '',
    assessment: consultation?.assessment ?? '',
    planNotes: consultation?.planNotes ?? '',
    nextVisitOn: consultation?.nextVisitOn ?? '',
  });
  const [customFields, setCustomFields] = useState<Record<string, unknown>>(() => ({ ...(consultation?.customFields ?? {}) }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (body: unknown) =>
      consultation
        ? api<Consultation>(`/clients/${clientId}/consultations/${consultation.id}`, { method: 'PATCH', body })
        : api<Consultation>(`/clients/${clientId}/consultations`, {
            method: 'POST',
            body,
          }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: recordKeys.consultations(clientId) });
      celebrate({ title: consultation ? 'Consulta actualizada' : 'Consulta guardada', description: consultation ? undefined : 'Ya está en el historial del cliente.' });
      onDone();
    },
  });
  const all = { ...fieldErrorsOf(save.error), ...errors };
  const field = (key: keyof typeof values) => ({
    id: `cons-${key}`,
    value: values[key],
    'aria-invalid': !!all[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setValues((v) => ({ ...v, [key]: e.target.value })),
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = consultationInputSchema.safeParse({
      ...values,
      occurredAt: fromLocalInput(values.occurredAt),
      customFields,
    });
    const next: Record<string, string> = parsed.success ? {} : zodFieldErrors(parsed.error);
    const custom = validateCustomFields(fields.data ?? [], customFields, {
      partial: false,
    });
    if (!custom.ok) for (const [k, m] of Object.entries(custom.errors)) next[`customFields.${k}`] = m;
    setErrors(next);
    if (parsed.success && custom.ok) save.mutate(parsed.data);
  }

  const addDays = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const steps: SheetStep[] = [
    {
      key: 'when',
      title: 'Cuándo',
      icon: CalendarClock,
      done: !!values.occurredAt,
      hasError: !!(all.consultationType || all.occurredAt || all.durationMin),
      content: (
        <>
          <FormField id="cons-consultationType" label="Tipo de consulta" group error={all.consultationType}>
            <ChoiceTiles
              name="cons-consultationType"
              size="sm"
              columns="sm:grid-cols-2"
              options={(Object.keys(CONSULTATION_TYPES) as ConsultationType[]).map((k) => ({ value: k, label: CONSULTATION_TYPES[k], ...TYPE_LOOK[k] }))}
              value={values.consultationType}
              onChange={(k) => setValues((v) => ({ ...v, consultationType: k }))}
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="cons-occurredAt" label="Fecha y hora" error={all.occurredAt}>
              <Input type="datetime-local" {...field('occurredAt')} />
            </FormField>
            <FormField id="cons-durationMin" label="Duración" error={all.durationMin}>
              <NumberStepper id="cons-durationMin" value={values.durationMin} onChange={(x) => setValues((v) => ({ ...v, durationMin: x }))} step={15} min={0} max={600} start={45} unit="min" invalid={!!all.durationMin} />
            </FormField>
          </div>
        </>
      ),
    },
    {
      key: 'notes',
      title: 'La consulta',
      icon: MessageSquareText,
      done: !!values.reason.trim() && !!values.notes.trim(),
      hasError: !!(all.reason || all.notes || all.assessment),
      content: (
        <>
          <FormField id="cons-reason" label="Motivo" error={all.reason}>
            <Input {...field('reason')} placeholder="Por ejemplo: revisar el plan de la semana" />
          </FormField>
          <FormField id="cons-notes" label="Notas de la consulta" error={all.notes}>
            <Textarea className="min-h-32" {...field('notes')} />
          </FormField>
          <FormField id="cons-assessment" label="Evaluación" error={all.assessment}>
            <Textarea {...field('assessment')} />
          </FormField>
        </>
      ),
    },
    {
      key: 'plan',
      title: 'Plan y seguimiento',
      icon: ListChecks,
      done: !!values.planNotes.trim(),
      hasError: !!(all.planNotes || all.nextVisitOn || Object.keys(all).some((k) => k.startsWith('customFields.'))),
      content: (
        <>
          <FormField id="cons-planNotes" label="Plan e indicaciones" error={all.planNotes}>
            <Textarea className="min-h-28" {...field('planNotes')} />
          </FormField>
          <FormField id="cons-nextVisitOn" label="Próxima cita" error={all.nextVisitOn}>
            <Input type="date" {...field('nextVisitOn')} className="sm:max-w-56" />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[
                ['En 1 semana', 7],
                ['En 2 semanas', 14],
                ['En 1 mes', 30],
              ].map(([label, days]) => {
                const date = addDays(days as number);
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setValues((v) => ({ ...v, nextVisitOn: date }))}
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                      values.nextVisitOn === date ? 'border-primary bg-secondary text-primary' : 'text-muted-foreground hover:border-primary/40 hover:text-foreground',
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </FormField>
          <CustomFieldInputs definitions={fields.data ?? []} values={customFields} errors={all} onChange={(key, value) => setCustomFields((v) => ({ ...v, [key]: value }))} />
        </>
      ),
    },
  ];

  return (
    <FormSheet
      onClose={onDone}
      onSubmit={submit}
      icon={Stethoscope}
      tone="bg-secondary text-primary"
      eyebrow="Consultas"
      title={consultation ? 'Editar consulta' : 'Nueva consulta'}
      description="Tres pasos: cuándo fue, qué se habló y qué sigue."
      steps={steps}
      pending={save.isPending}
      error={save.error?.message}
      wide
    />
  );
}
