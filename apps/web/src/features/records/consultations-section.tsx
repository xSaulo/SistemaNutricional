import { type Consultation, consultationInputSchema, type ConsultationType, CONSULTATION_TYPES, sentence, validateCustomFields } from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { CustomFieldInputs } from '@/features/clients/custom-field-inputs';
import { api, fieldErrorsOf } from '@/lib/api';
import { formatDate, formatDateTime, fromLocalInput, toLocalInput } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { recordKeys, useConsultations, useCustomFieldsFor } from './queries';
import { Loading } from '@/components/loading';

/** Historial de consultas, de la más reciente a la más antigua. */
export function ConsultationsSection({ clientId, editable }: { clientId: string; editable: boolean }) {
  const list = useConsultations(clientId);
  const [creating, setCreating] = useState(false);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Consultas</h2>
        {editable && !creating && <Button onClick={() => setCreating(true)}>Nueva consulta</Button>}
      </div>
      {creating && <ConsultationForm clientId={clientId} onDone={() => setCreating(false)} />}
      {list.error && <Alert>{list.error.message}</Alert>}
      {list.isPending && <Loading />}
      {list.isSuccess && items.length === 0 && !creating && <p className="text-muted-foreground">Todavía no hay consultas anotadas.</p>}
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

  if (editing) return <ConsultationForm clientId={clientId} consultation={c} onDone={() => setEditing(false)} />;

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
    <Card>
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

  return (
    <form noValidate onSubmit={submit}>
      <Card>
        <CardHeader>
          <CardTitle>{consultation ? 'Editar consulta' : 'Nueva consulta'}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {save.error && <Alert>{save.error.message}</Alert>}
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="cons-consultationType" label="Tipo" error={all.consultationType}>
              <Select {...field('consultationType')}>
                {Object.entries(CONSULTATION_TYPES).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="cons-occurredAt" label="Fecha y hora" error={all.occurredAt}>
              <Input type="datetime-local" {...field('occurredAt')} />
            </FormField>
            <FormField id="cons-durationMin" label="Duración (minutos)" error={all.durationMin}>
              <Input inputMode="numeric" {...field('durationMin')} />
            </FormField>
          </div>
          <FormField id="cons-reason" label="Motivo" error={all.reason}>
            <Input {...field('reason')} />
          </FormField>
          <FormField id="cons-notes" label="Notas de la consulta" error={all.notes}>
            <Textarea className="min-h-32" {...field('notes')} />
          </FormField>
          <FormField id="cons-assessment" label="Evaluación" error={all.assessment}>
            <Textarea {...field('assessment')} />
          </FormField>
          <FormField id="cons-planNotes" label="Plan e indicaciones" error={all.planNotes}>
            <Textarea {...field('planNotes')} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="cons-nextVisitOn" label="Próxima cita" error={all.nextVisitOn}>
              <Input type="date" {...field('nextVisitOn')} />
            </FormField>
          </div>
          <CustomFieldInputs
            definitions={fields.data ?? []}
            values={customFields}
            errors={all}
            onChange={(key, value) => setCustomFields((v) => ({ ...v, [key]: value }))}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onDone}>
              Cancelar
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Guardando…' : 'Guardar'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
