import {
  ALLERGENS,
  type Allergen,
  type Condition,
  type ConditionKind,
  conditionInputSchema,
  CONDITION_KINDS,
  FOOD_ALERT_KINDS,
  type Medication,
  medicationInputSchema,
  MEDICATION_KIND_LABELS,
  type Severity,
  SEVERITY_LABELS,
} from '@sn/shared';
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
import { api, fieldErrorsOf } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { recordKeys, useConditions, useMedications } from './queries';

const severityTone = (s: Severity | null) => (s === 'severe' || s === 'life_threatening' ? 'danger' : 'neutral');

/** Alergias, intolerancias, enfermedades, antecedentes, lesiones y cirugías. */
export function ConditionsSection({ clientId, editable }: { clientId: string; editable: boolean }) {
  const qc = useQueryClient();
  const list = useConditions(clientId);
  const [editing, setEditing] = useState<Condition | 'new' | null>(null);
  const toggle = useMutation({
    mutationFn: (c: Condition) =>
      api<Condition>(`/clients/${clientId}/conditions/${c.id}`, {
        method: 'PATCH',
        body: { isActive: !c.isActive },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: recordKeys.conditions(clientId) }),
  });

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle>Condiciones y antecedentes</CardTitle>
        {editable && editing === null && (
          <Button variant="outline" size="sm" onClick={() => setEditing('new')}>
            Agregar
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {list.error && <Alert>{list.error.message}</Alert>}
        {toggle.error && <Alert>{toggle.error.message}</Alert>}
        {editing && <ConditionForm clientId={clientId} condition={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} />}
        {list.data?.length === 0 && editing === null && <p className="text-sm text-muted-foreground">Sin alergias, enfermedades ni antecedentes anotados.</p>}
        <ul className="divide-y">
          {list.data?.map((c) => (
            <li key={c.id} className={`flex flex-wrap items-start gap-2 py-3 ${c.isActive ? '' : 'opacity-60'}`}>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-medium">
                  {c.name}
                  {c.code && (ALLERGENS[c.code as Allergen] ?? c.code).toLowerCase() !== c.name.trim().toLowerCase() && (
                    <span className="ml-1 text-sm font-normal text-muted-foreground"> ({ALLERGENS[c.code as Allergen] ?? c.code})</span>
                  )}
                </p>
                <div className="flex flex-wrap gap-1">
                  <Badge tone={FOOD_ALERT_KINDS.includes(c.kind) ? 'accent' : 'neutral'}>{CONDITION_KINDS[c.kind]}</Badge>
                  {c.severity && <Badge tone={severityTone(c.severity)}>{SEVERITY_LABELS[c.severity]}</Badge>}
                  {!c.isActive && <Badge>Inactiva</Badge>}
                </div>
                {(c.relationship || c.onsetDate) && (
                  <p className="text-sm text-muted-foreground">
                    {[c.relationship, c.onsetDate && `desde ${formatDate(c.onsetDate)}`, c.resolvedAt && `hasta ${formatDate(c.resolvedAt)}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
                {c.details && <p className="whitespace-pre-line text-sm">{c.details}</p>}
              </div>
              {editable && (
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(c)}>
                    Editar
                  </Button>
                  <Button size="sm" variant="ghost" disabled={toggle.isPending} onClick={() => toggle.mutate(c)}>
                    {c.isActive ? 'Desactivar' : 'Reactivar'}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function ConditionForm({ clientId, condition, onDone }: { clientId: string; condition?: Condition; onDone: () => void }) {
  const qc = useQueryClient();
  const [values, setValues] = useState({
    kind: (condition?.kind ?? 'food_allergy') as ConditionKind,
    name: condition?.name ?? '',
    code: condition?.code ?? '',
    severity: (condition?.severity ?? '') as Severity | '',
    relationship: condition?.relationship ?? '',
    details: condition?.details ?? '',
    onsetDate: condition?.onsetDate ?? '',
    resolvedAt: condition?.resolvedAt ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (body: unknown) =>
      condition
        ? api<Condition>(`/clients/${clientId}/conditions/${condition.id}`, {
            method: 'PATCH',
            body,
          })
        : api<Condition>(`/clients/${clientId}/conditions`, {
            method: 'POST',
            body,
          }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: recordKeys.conditions(clientId) });
      onDone();
    },
  });
  const all = { ...fieldErrorsOf(save.error), ...errors };
  const field = (key: keyof typeof values) => ({
    id: `cond-${key}`,
    value: values[key],
    'aria-invalid': !!all[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setValues((v) => ({ ...v, [key]: e.target.value })),
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = conditionInputSchema.safeParse({
      ...values,
      severity: values.severity || null,
    });
    setErrors(parsed.success ? {} : zodFieldErrors(parsed.error));
    if (parsed.success) save.mutate(parsed.data);
  }

  const familyHistory = values.kind === 'family_history';
  const foodKind = FOOD_ALERT_KINDS.includes(values.kind);
  return (
    <form noValidate onSubmit={submit} className="space-y-4 rounded-md border p-4">
      {save.error && <Alert>{save.error.message}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="cond-kind" label="Tipo" error={all.kind}>
          <Select {...field('kind')} onChange={(e) => setValues((v) => ({ ...v, kind: e.target.value as ConditionKind, code: '' }))}>
            {Object.entries(CONDITION_KINDS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id="cond-name" label="Nombre *" error={all.name}>
          <Input autoFocus {...field('name')} placeholder={values.kind === 'food_allergy' ? 'Por ejemplo: maní' : undefined} />
        </FormField>
        <FormField id="cond-severity" label="Gravedad" error={all.severity}>
          <Select {...field('severity')}>
            <option value="">Sin indicar</option>
            {Object.entries(SEVERITY_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        </FormField>
        {familyHistory ? (
          <FormField id="cond-relationship" label="Familiar" error={all.relationship}>
            <Input {...field('relationship')} placeholder="Por ejemplo: madre" />
          </FormField>
        ) : foodKind ? (
          <FormField id="cond-code" label="Alérgeno (para avisar en los planes)" error={all.code}>
            <Select {...field('code')}>
              <option value="">Otro o sin indicar</option>
              {(Object.keys(ALLERGENS) as Allergen[]).map((k) => (
                <option key={k} value={k}>
                  {ALLERGENS[k]}
                </option>
              ))}
            </Select>
          </FormField>
        ) : (
          <FormField id="cond-code" label="Código CIE-10 (opcional)" error={all.code}>
            <Input {...field('code')} />
          </FormField>
        )}
        <FormField id="cond-onsetDate" label="Desde" error={all.onsetDate}>
          <Input type="date" {...field('onsetDate')} />
        </FormField>
        <FormField id="cond-resolvedAt" label="Hasta (si ya pasó)" error={all.resolvedAt}>
          <Input type="date" {...field('resolvedAt')} />
        </FormField>
      </div>
      <FormField id="cond-details" label="Detalles" error={all.details}>
        <Textarea {...field('details')} />
      </FormField>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Guardando…' : 'Guardar'}
        </Button>
      </div>
    </form>
  );
}

/** Medicamentos y suplementos que el cliente ya toma. */
export function MedicationsSection({ clientId, editable }: { clientId: string; editable: boolean }) {
  const qc = useQueryClient();
  const list = useMedications(clientId);
  const [editing, setEditing] = useState<Medication | 'new' | null>(null);
  const toggle = useMutation({
    mutationFn: (m: Medication) =>
      api<Medication>(`/clients/${clientId}/medications/${m.id}`, {
        method: 'PATCH',
        body: { isActive: !m.isActive },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: recordKeys.medications(clientId) }),
  });

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle>Medicamentos y suplementos</CardTitle>
        {editable && editing === null && (
          <Button variant="outline" size="sm" onClick={() => setEditing('new')}>
            Agregar
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {list.error && <Alert>{list.error.message}</Alert>}
        {toggle.error && <Alert>{toggle.error.message}</Alert>}
        {editing && <MedicationForm clientId={clientId} medication={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} />}
        {list.data?.length === 0 && editing === null && <p className="text-sm text-muted-foreground">No toma medicamentos ni suplementos anotados.</p>}
        <ul className="divide-y">
          {list.data?.map((m) => (
            <li key={m.id} className={`flex flex-wrap items-start gap-2 py-3 ${m.isActive ? '' : 'opacity-60'}`}>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-medium">
                  {m.name} <Badge className="ml-1">{MEDICATION_KIND_LABELS[m.kind]}</Badge>
                  {!m.isActive && <Badge className="ml-1">Ya no lo toma</Badge>}
                </p>
                {(m.dose || m.frequency || m.reason) && (
                  <p className="text-sm text-muted-foreground">{[m.dose, m.frequency, m.reason].filter(Boolean).join(' · ')}</p>
                )}
                {m.notes && <p className="whitespace-pre-line text-sm">{m.notes}</p>}
              </div>
              {editable && (
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(m)}>
                    Editar
                  </Button>
                  <Button size="sm" variant="ghost" disabled={toggle.isPending} onClick={() => toggle.mutate(m)}>
                    {m.isActive ? 'Ya no lo toma' : 'Lo toma de nuevo'}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function MedicationForm({ clientId, medication, onDone }: { clientId: string; medication?: Medication; onDone: () => void }) {
  const qc = useQueryClient();
  const [values, setValues] = useState({
    kind: medication?.kind ?? ('medication' as 'medication' | 'supplement'),
    name: medication?.name ?? '',
    dose: medication?.dose ?? '',
    frequency: medication?.frequency ?? '',
    reason: medication?.reason ?? '',
    startedOn: medication?.startedOn ?? '',
    endedOn: medication?.endedOn ?? '',
    notes: medication?.notes ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (body: unknown) =>
      medication
        ? api<Medication>(`/clients/${clientId}/medications/${medication.id}`, {
            method: 'PATCH',
            body,
          })
        : api<Medication>(`/clients/${clientId}/medications`, {
            method: 'POST',
            body,
          }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: recordKeys.medications(clientId) });
      onDone();
    },
  });
  const all = { ...fieldErrorsOf(save.error), ...errors };
  const field = (key: keyof typeof values) => ({
    id: `med-${key}`,
    value: values[key],
    'aria-invalid': !!all[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setValues((v) => ({ ...v, [key]: e.target.value })),
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = medicationInputSchema.safeParse(values);
    setErrors(parsed.success ? {} : zodFieldErrors(parsed.error));
    if (parsed.success) save.mutate(parsed.data);
  }

  return (
    <form noValidate onSubmit={submit} className="space-y-4 rounded-md border p-4">
      {save.error && <Alert>{save.error.message}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="med-kind" label="Tipo" error={all.kind}>
          <Select {...field('kind')}>
            {Object.entries(MEDICATION_KIND_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id="med-name" label="Nombre *" error={all.name}>
          <Input autoFocus {...field('name')} />
        </FormField>
        <FormField id="med-dose" label="Dosis" error={all.dose}>
          <Input {...field('dose')} placeholder="Por ejemplo: 500 mg" />
        </FormField>
        <FormField id="med-frequency" label="Frecuencia" error={all.frequency}>
          <Input {...field('frequency')} placeholder="Por ejemplo: dos veces al día" />
        </FormField>
        <FormField id="med-reason" label="Para qué lo toma" error={all.reason}>
          <Input {...field('reason')} />
        </FormField>
        <FormField id="med-startedOn" label="Desde" error={all.startedOn}>
          <Input type="date" {...field('startedOn')} />
        </FormField>
      </div>
      <FormField id="med-notes" label="Notas" error={all.notes}>
        <Textarea {...field('notes')} />
      </FormField>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Guardando…' : 'Guardar'}
        </Button>
      </div>
    </form>
  );
}

/** Alergias, intolerancias y restricciones activas, a la vista en toda la ficha. */
export function FoodAlerts({ clientId }: { clientId: string }) {
  const list = useConditions(clientId);
  const alerts = (list.data ?? []).filter((c) => c.isActive && FOOD_ALERT_KINDS.includes(c.kind));
  if (!alerts.length) return null;
  return (
    <div role="note" className="rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm">
      <span className="font-medium text-destructive">Alergias y restricciones: </span>
      {alerts.map((c, i) => (
        <span key={c.id}>
          {i > 0 && ', '}
          {c.name}
          {c.severity ? ` (${SEVERITY_LABELS[c.severity].toLowerCase()})` : ''}
        </span>
      ))}
    </div>
  );
}
