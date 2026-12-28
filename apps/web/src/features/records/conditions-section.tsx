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
import {
  Ban,
  Bandage,
  CalendarDays,
  ListChecks,
  ClipboardPen,
  HeartPulse,
  Leaf,
  type LucideIcon,
  Milk,
  Pill,
  Plus,
  Scissors,
  ShieldAlert,
  ShieldCheck,
  Users,
  Wheat,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { EmptyState } from '@/components/empty-state';
import { FormField } from '@/components/form-field';
import { celebrate } from '@/components/form/celebrate';
import { DaysPicker } from '@/components/board/editor-toolbar';
import { ChoiceChips, ChoiceTiles, SwitchField } from '@/components/form/choices';
import { FormBlock, FormSheet } from '@/components/form/form-sheet';
import { filledShare } from '@/components/form/progress';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { api, fieldErrorsOf } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { daysLabel } from '@/features/nutrition/plan-view';
import { recordKeys, useConditions, useMedications } from './queries';

const severityTone = (s: Severity | null) => (s === 'severe' || s === 'life_threatening' ? 'danger' : 'neutral');

/** Ícono y color de cada tipo de condición (D147). */
const KIND_LOOK: Record<ConditionKind, { icon: LucideIcon; tone: string }> = {
  food_allergy: { icon: Wheat, tone: 'bg-attention-soft text-attention-soft-foreground' },
  intolerance: { icon: Milk, tone: 'bg-warning-soft text-warning-soft-foreground' },
  restriction: { icon: Ban, tone: 'bg-attention-soft text-attention-soft-foreground' },
  drug_allergy: { icon: Pill, tone: 'bg-violet-soft text-violet-soft-foreground' },
  disease: { icon: HeartPulse, tone: 'bg-info-soft text-info-soft-foreground' },
  personal_history: { icon: ClipboardPen, tone: 'bg-secondary text-secondary-foreground' },
  family_history: { icon: Users, tone: 'bg-violet-soft text-violet-soft-foreground' },
  injury: { icon: Bandage, tone: 'bg-warning-soft text-warning-soft-foreground' },
  surgery: { icon: Scissors, tone: 'bg-info-soft text-info-soft-foreground' },
};

const MED_LOOK = {
  medication: { icon: Pill, tone: 'bg-info-soft text-info-soft-foreground' },
  supplement: { icon: Leaf, tone: 'bg-accent-soft text-accent-soft-foreground' },
} as const;

const FREQUENCIES = ['Una vez al día', 'Dos veces al día', 'Cada 8 horas', 'Una vez por semana', 'Cuando lo necesita'];

/** Fila de una lista del expediente: ícono del tipo, texto y acciones. */
function RecordRow({ icon: Icon, tone, inactive, children, actions }: { icon: LucideIcon; tone: string; inactive?: boolean; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <li className={cn('flex flex-wrap items-start gap-3 py-3', inactive && 'opacity-60')}>
      <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl', inactive ? 'bg-muted text-muted-foreground' : tone)}>
        <Icon aria-hidden className="size-5" />
      </span>
      <div className="min-w-0 flex-1 space-y-1">{children}</div>
      {actions && <div className="flex gap-1">{actions}</div>}
    </li>
  );
}

/** Alergias, intolerancias, enfermedades, antecedentes, lesiones y cirugías. */
export function ConditionsSection({ clientId, editable }: { clientId: string; editable: boolean }) {
  const qc = useQueryClient();
  const list = useConditions(clientId);
  const [editing, setEditing] = useState<Condition | 'new' | null>(null);
  // Al agregar, «Guardar y agregar otra» vuelve a abrir la hoja en blanco.
  const [round, setRound] = useState({ added: 0, n: 0 });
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
        <CardTitle className="flex items-center gap-2">
          <span className="grid size-8 place-items-center rounded-lg bg-attention-soft text-attention-soft-foreground">
            <ShieldAlert aria-hidden className="size-4" />
          </span>
          Condiciones y antecedentes
        </CardTitle>
        {editable && !!list.data?.length && (
          <Button variant="outline" size="sm" onClick={() => setEditing('new')}>
            <Plus className="size-4" aria-hidden />
            Agregar
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {list.error && <Alert>{list.error.message}</Alert>}
        {toggle.error && <Alert>{toggle.error.message}</Alert>}
        {editing && (
          <ConditionForm
            key={round.n}
            clientId={clientId}
            condition={editing === 'new' ? undefined : editing}
            another={editing === 'new' ? { added: round.added, onAnother: () => setRound((r) => ({ added: r.added + 1, n: r.n + 1 })) } : undefined}
            onDone={() => {
              setEditing(null);
              setRound((r) => ({ added: 0, n: r.n + 1 }));
            }}
          />
        )}
        {list.data?.length === 0 && (
          <EmptyState
            icon={ShieldCheck}
            title="Nada anotado todavía"
            description="Alergias, intolerancias, enfermedades, antecedentes, lesiones o cirugías. Las alergias avisan al armar los planes."
            action={
              editable && (
                <Button size="sm" onClick={() => setEditing('new')}>
                  <Plus className="size-4" aria-hidden />
                  Agregar
                </Button>
              )
            }
          />
        )}
        <ul className="stagger divide-y">
          {list.data?.map((c) => (
            <RecordRow
              key={c.id}
              icon={KIND_LOOK[c.kind].icon}
              tone={KIND_LOOK[c.kind].tone}
              inactive={!c.isActive}
              actions={
                editable && (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(c)}>
                      Editar
                    </Button>
                    <Button size="sm" variant="ghost" disabled={toggle.isPending} onClick={() => toggle.mutate(c)}>
                      {c.isActive ? 'Desactivar' : 'Reactivar'}
                    </Button>
                  </>
                )
              }
            >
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
                  {[c.relationship, c.onsetDate && `desde ${formatDate(c.onsetDate)}`, c.resolvedAt && `hasta ${formatDate(c.resolvedAt)}`].filter(Boolean).join(' · ')}
                </p>
              )}
              {c.details && <p className="whitespace-pre-line text-sm">{c.details}</p>}
            </RecordRow>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/**
 * Hoja de una condición. Con `another` (al agregar) tiene «Guardar y agregar
 * otra»; con `chained` viene de terminar los hábitos y se puede saltar (D147).
 */
export function ConditionForm({
  clientId,
  condition,
  onDone,
  another,
  chained,
}: {
  clientId: string;
  condition?: Condition;
  onDone: () => void;
  another?: { added: number; onAnother: () => void };
  chained?: boolean;
}) {
  const qc = useQueryClient();
  const again = useRef(false);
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
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: recordKeys.conditions(clientId) });
      celebrate({
        title: condition ? 'Condición actualizada' : 'Condición agregada',
        description: FOOD_ALERT_KINDS.includes(saved.kind) ? 'Se avisará al armar sus planes alimenticios.' : undefined,
      });
      if (again.current && another) another.onAnother();
      else onDone();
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
    again.current = ((e.nativeEvent as SubmitEvent).submitter as HTMLElement | null)?.dataset.another !== undefined;
    const parsed = conditionInputSchema.safeParse({
      ...values,
      severity: values.severity || null,
    });
    setErrors(parsed.success ? {} : zodFieldErrors(parsed.error));
    if (parsed.success) save.mutate(parsed.data);
  }

  const familyHistory = values.kind === 'family_history';
  const foodKind = FOOD_ALERT_KINDS.includes(values.kind);
  const look = KIND_LOOK[values.kind];
  return (
    <FormSheet
      onClose={onDone}
      onSubmit={submit}
      icon={look.icon}
      tone={look.tone}
      eyebrow={chained ? 'Expediente · sigue' : 'Expediente'}
      title={condition ? 'Editar condición' : chained ? 'Condiciones y antecedentes' : 'Nueva condición'}
      description={
        another && another.added > 0
          ? `${another.added === 1 ? 'Una agregada' : `${another.added} agregadas`}. ¿Tiene alguna más?`
          : chained
            ? '¿Tiene alergias, enfermedades, antecedentes, lesiones o cirugías? Si no, podés saltar este paso.'
            : foodKind
              ? 'Las alergias, intolerancias y restricciones se avisan al armar los planes.'
              : 'Enfermedades, antecedentes, lesiones y cirugías.'
      }
      cancelLabel={chained || (another && another.added > 0) ? (another && another.added > 0 ? 'Terminar' : 'Saltar') : undefined}
      altSubmit={
        another && (
          <Button type="submit" variant="outline" data-save data-another disabled={save.isPending} className="order-1">
            <Plus className="size-4" aria-hidden />
            <span className="sm:hidden">Otra</span>
            <span className="hidden sm:inline">Guardar y agregar otra</span>
          </Button>
        )
      }
      progress={filledShare([values.name, values.severity, familyHistory ? values.relationship : values.code, values.onsetDate, values.details])}
      pending={save.isPending}
      error={save.error?.message}
      wide
    >
      <FormField id="cond-kind" label="¿Qué es?" group error={all.kind}>
        <ChoiceTiles
          name="cond-kind"
          size="sm"
          options={(Object.keys(CONDITION_KINDS) as ConditionKind[]).map((k) => ({ value: k, label: CONDITION_KINDS[k], ...KIND_LOOK[k] }))}
          value={values.kind}
          onChange={(k) => setValues((v) => ({ ...v, kind: k, code: '' }))}
        />
      </FormField>
      <FormField id="cond-name" label="Nombre *" error={all.name}>
        <Input autoFocus {...field('name')} placeholder={values.kind === 'food_allergy' ? 'Por ejemplo: maní' : undefined} />
      </FormField>
      <FormField id="cond-severity" label="Gravedad" group error={all.severity}>
        <ChoiceChips<Severity | ''>
          name="cond-severity"
          options={[{ value: '', label: 'Sin indicar' }, ...(Object.keys(SEVERITY_LABELS) as Severity[]).map((k) => ({ value: k, label: SEVERITY_LABELS[k] }))]}
          value={values.severity}
          onChange={(x) => setValues((v) => ({ ...v, severity: x }))}
        />
      </FormField>
      {familyHistory ? (
        <FormField id="cond-relationship" label="Familiar" error={all.relationship}>
          <Input {...field('relationship')} placeholder="Por ejemplo: madre" />
        </FormField>
      ) : foodKind ? (
        <FormField id="cond-code" label="Alérgeno" group hint="Con el alérgeno, el plan avisa si un alimento lo tiene." error={all.code}>
          <ChoiceChips<Allergen | ''>
            name="cond-code"
            options={[{ value: '', label: 'Otro o sin indicar' }, ...(Object.keys(ALLERGENS) as Allergen[]).map((k) => ({ value: k, label: ALLERGENS[k] }))]}
            value={values.code as Allergen | ''}
            onChange={(x) => setValues((v) => ({ ...v, code: x }))}
          />
        </FormField>
      ) : (
        <FormField id="cond-code" label="Código CIE-10 (opcional)" error={all.code}>
          <Input {...field('code')} />
        </FormField>
      )}
      <FormBlock title="Cuándo" icon={CalendarDays}>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="cond-onsetDate" label="Desde" error={all.onsetDate}>
            <Input type="date" {...field('onsetDate')} />
          </FormField>
          <FormField id="cond-resolvedAt" label="Hasta (si ya pasó)" error={all.resolvedAt}>
            <Input type="date" {...field('resolvedAt')} />
          </FormField>
        </div>
      </FormBlock>
      <FormField id="cond-details" label="Detalles" error={all.details}>
        <Textarea {...field('details')} />
      </FormField>
    </FormSheet>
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
        <CardTitle className="flex items-center gap-2">
          <span className="grid size-8 place-items-center rounded-lg bg-info-soft text-info-soft-foreground">
            <Pill aria-hidden className="size-4" />
          </span>
          Medicamentos y suplementos
        </CardTitle>
        {editable && !!list.data?.length && (
          <Button variant="outline" size="sm" onClick={() => setEditing('new')}>
            <Plus className="size-4" aria-hidden />
            Agregar
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {list.error && <Alert>{list.error.message}</Alert>}
        {toggle.error && <Alert>{toggle.error.message}</Alert>}
        {editing && <MedicationForm clientId={clientId} medication={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} />}
        {list.data?.length === 0 && (
          <EmptyState
            icon={Pill}
            title="No toma nada anotado"
            description="Medicamentos y suplementos que toma o que le indicás, con su dosis. Los que van en su checklist le llegan como recordatorio."
            action={
              editable && (
                <Button size="sm" onClick={() => setEditing('new')}>
                  <Plus className="size-4" aria-hidden />
                  Agregar
                </Button>
              )
            }
          />
        )}
        <ul className="stagger divide-y">
          {list.data?.map((m) => (
            <RecordRow
              key={m.id}
              icon={MED_LOOK[m.kind].icon}
              tone={MED_LOOK[m.kind].tone}
              inactive={!m.isActive}
              actions={
                editable && (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(m)}>
                      Editar
                    </Button>
                    <Button size="sm" variant="ghost" disabled={toggle.isPending} onClick={() => toggle.mutate(m)}>
                      {m.isActive ? 'Ya no lo toma' : 'Lo toma de nuevo'}
                    </Button>
                  </>
                )
              }
            >
              <p className="font-medium">
                {m.name} <Badge className="ml-1">{MEDICATION_KIND_LABELS[m.kind]}</Badge>
                {!m.isActive && <Badge className="ml-1">Ya no lo toma</Badge>}
              </p>
              {(m.dose || m.frequency || m.reason) && <p className="text-sm text-muted-foreground">{[m.dose, m.frequency, m.reason].filter(Boolean).join(' · ')}</p>}
              {m.daysOfWeek != null && (
                <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                  <Badge tone="accent">
                    <ListChecks aria-hidden className="size-3" />
                    En el checklist
                  </Badge>
                  {[m.timingNote, m.scheduledTime, m.daysOfWeek !== 127 && daysLabel(m.daysOfWeek)].filter(Boolean).join(' · ')}
                </p>
              )}
              {m.notes && <p className="whitespace-pre-line text-sm">{m.notes}</p>}
            </RecordRow>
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
    timingNote: medication?.timingNote ?? '',
    scheduledTime: medication?.scheduledTime ?? '',
    startedOn: medication?.startedOn ?? '',
    endedOn: medication?.endedOn ?? '',
    notes: medication?.notes ?? '',
  });
  // Con días, va en su checklist diario y sus recordatorios (D155).
  const [days, setDays] = useState<number | null>(medication ? medication.daysOfWeek : null);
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
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: recordKeys.medications(clientId) });
      celebrate({ title: medication ? 'Cambios guardados' : `${MEDICATION_KIND_LABELS[saved.kind]} agregado` });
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
    const parsed = medicationInputSchema.safeParse({
      ...values,
      daysOfWeek: days,
      timingNote: days == null ? null : values.timingNote,
      scheduledTime: days == null ? null : values.scheduledTime,
    });
    setErrors(parsed.success ? {} : zodFieldErrors(parsed.error));
    if (parsed.success) save.mutate(parsed.data);
  }

  const look = MED_LOOK[values.kind];
  return (
    <FormSheet
      onClose={onDone}
      onSubmit={submit}
      icon={look.icon}
      tone={look.tone}
      eyebrow="Plan alimenticio"
      title={medication ? `Editar ${MEDICATION_KIND_LABELS[values.kind].toLowerCase()}` : 'Nuevo medicamento o suplemento'}
      progress={filledShare([values.name, values.dose, values.frequency, values.reason, days == null ? values.startedOn : values.timingNote])}
      pending={save.isPending}
      error={save.error?.message}
    >
      <FormField id="med-kind" label="Tipo" group error={all.kind}>
        <ChoiceTiles
          name="med-kind"
          columns="grid-cols-2"
          options={(['medication', 'supplement'] as const).map((k) => ({ value: k, label: MEDICATION_KIND_LABELS[k], ...MED_LOOK[k] }))}
          value={values.kind}
          onChange={(k) => setValues((v) => ({ ...v, kind: k }))}
        />
      </FormField>
      <FormField id="med-name" label="Nombre *" error={all.name}>
        <Input autoFocus {...field('name')} placeholder={values.kind === 'supplement' ? 'Por ejemplo: vitamina D' : 'Por ejemplo: metformina'} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="med-dose" label="Dosis" error={all.dose}>
          <Input {...field('dose')} placeholder="Por ejemplo: 500 mg" />
        </FormField>
        <FormField id="med-reason" label="Para qué lo toma" error={all.reason}>
          <Input {...field('reason')} />
        </FormField>
      </div>
      <FormField id="med-frequency" label="Frecuencia" error={all.frequency}>
        <Input {...field('frequency')} placeholder="Por ejemplo: dos veces al día" />
        <div className="mt-2 flex flex-wrap gap-1.5">
          {FREQUENCIES.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setValues((v) => ({ ...v, frequency: f }))}
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                values.frequency === f ? 'border-primary bg-secondary text-primary' : 'text-muted-foreground hover:border-primary/40 hover:text-foreground',
              )}
            >
              {f}
            </button>
          ))}
        </div>
      </FormField>
      <SwitchField
        id="med-checklist"
        label="Va en su checklist diario"
        description="Lo marca cada día que le toca y le llega un recordatorio a la hora que pongás."
        checked={days != null}
        onChange={(on) => setDays(on ? 127 : null)}
      />
      {days != null && (
        <FormBlock title="Cuándo lo toma" icon={CalendarDays}>
          <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
            <FormField id="med-timingNote" label="Cuándo tomarlo" error={all.timingNote}>
              <Input {...field('timingNote')} placeholder="Por ejemplo: después de almorzar" />
            </FormField>
            <FormField id="med-scheduledTime" label="Hora del recordatorio" error={all.scheduledTime}>
              <Input type="time" {...field('scheduledTime')} />
            </FormField>
          </div>
          <FormField id="med-days" label="Días" group error={all.daysOfWeek}>
            <DaysPicker id="med-days" value={days} onChange={(v) => setDays(v || days)} />
          </FormField>
        </FormBlock>
      )}
      <FormField id="med-startedOn" label="Desde" error={all.startedOn}>
        <Input type="date" {...field('startedOn')} className="sm:max-w-56" />
      </FormField>
      <FormField id="med-notes" label="Notas" error={all.notes}>
        <Textarea {...field('notes')} />
      </FormField>
    </FormSheet>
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
