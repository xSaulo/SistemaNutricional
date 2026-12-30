import { ACTIVITY_LEVELS, ALCOHOL_LABELS, type Goal, GOALS, type Intake, intakeInputSchema, SMOKING_LABELS, validateCustomFields } from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Bike,
  Cigarette,
  Dumbbell,
  Flame,
  Footprints,
  GlassWater,
  Heart,
  type LucideIcon,
  Moon,
  NotebookPen,
  Pencil,
  Sofa,
  Target,
  Utensils,
  Wine,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { FormField } from '@/components/form-field';
import { celebrate } from '@/components/form/celebrate';
import { ChoiceChips, ChoiceTiles, MultiChips, NumberStepper, ScalePicker } from '@/components/form/choices';
import { FormBlock, FormSheet, type SheetStep } from '@/components/form/form-sheet';
import { isFilled, ProgressRing } from '@/components/form/progress';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/cn';
import { CustomFieldInputs } from '@/features/clients/custom-field-inputs';
import { api, fieldErrorsOf } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { ConditionForm } from './conditions-section';
import { recordKeys, useCustomFieldsFor, useIntake } from './queries';
import { Loading } from '@/components/loading';

type Values = {
  goals: Goal[];
  goalNotes: string;
  activityLevel: string;
  sleepHours: string;
  stressLevel: string;
  smoking: string;
  alcohol: string;
  mealsPerDay: string;
  waterIntakeL: string;
  foodPreferences: string;
  observations: string;
  customFields: Record<string, unknown>;
};

const num = (v: number | null) => (v == null ? '' : String(v));

function toValues(i: Intake): Values {
  return {
    goals: i.goals,
    goalNotes: i.goalNotes ?? '',
    activityLevel: i.activityLevel ?? '',
    sleepHours: num(i.sleepHours),
    stressLevel: num(i.stressLevel),
    smoking: i.smoking ?? '',
    alcohol: i.alcohol ?? '',
    mealsPerDay: num(i.mealsPerDay),
    waterIntakeL: num(i.waterIntakeL),
    foodPreferences: i.foodPreferences ?? '',
    observations: i.observations ?? '',
    customFields: { ...i.customFields },
  };
}

const ACTIVITY_LOOK: Record<string, LucideIcon> = { sedentary: Sofa, light: Footprints, moderate: Bike, active: Dumbbell, very_active: Flame };

/** Partes del formulario de hábitos (D147): cada una es un paso de la hoja. */
const PARTS: Array<{ key: string; title: string; icon: LucideIcon; tone: string; fields: Array<keyof Values> }> = [
  { key: 'goals', title: 'Objetivos', icon: Target, tone: 'bg-violet-soft text-violet-soft-foreground', fields: ['goals', 'goalNotes'] },
  { key: 'activity', title: 'Actividad y descanso', icon: Moon, tone: 'bg-info-soft text-info-soft-foreground', fields: ['activityLevel', 'sleepHours', 'stressLevel'] },
  { key: 'meals', title: 'Comidas y agua', icon: Utensils, tone: 'bg-accent-soft text-accent-soft-foreground', fields: ['mealsPerDay', 'waterIntakeL'] },
  { key: 'habits', title: 'Tabaco y alcohol', icon: Wine, tone: 'bg-warning-soft text-warning-soft-foreground', fields: ['smoking', 'alcohol'] },
  { key: 'notes', title: 'Gustos y notas', icon: Heart, tone: 'bg-attention-soft text-attention-soft-foreground', fields: ['foodPreferences', 'observations'] },
];

/** Una parte cuenta como lista cuando tiene lo principal (las notas son opcionales). */
const partDone = (key: string, v: Values) => {
  switch (key) {
    case 'goals':
      return v.goals.length > 0;
    case 'activity':
      return isFilled(v.activityLevel) && isFilled(v.sleepHours) && isFilled(v.stressLevel);
    case 'meals':
      return isFilled(v.mealsPerDay) && isFilled(v.waterIntakeL);
    case 'habits':
      return isFilled(v.smoking) && isFilled(v.alcohol);
    default:
      return isFilled(v.foodPreferences);
  }
};

/** Objetivos, hábitos y preferencias del cliente. */
export function IntakeSection({ clientId, editable }: { clientId: string; editable: boolean }) {
  const intake = useIntake(clientId);
  const fields = useCustomFieldsFor('client_intake');
  const [editing, setEditing] = useState(false);
  // Al terminar los hábitos sigue de una «Condiciones y antecedentes» (D147).
  const [next, setNext] = useState<{ added: number; round: number } | null>(null);

  if (intake.isPending) return <Loading />;
  if (intake.error) return <Alert>{intake.error.message}</Alert>;
  const i = intake.data;
  const v = toValues(i);
  const parts = PARTS.map((p) => ({ ...p, done: partDone(p.key, v) }));
  const done = parts.filter((p) => p.done).length;

  const byPart: Record<string, Array<[string, string | null]>> = {
    goals: [
      ['Objetivos', i.goals.length ? i.goals.map((g) => GOALS[g]).join(', ') : null],
      ['Sobre los objetivos', i.goalNotes],
    ],
    activity: [
      ['Actividad física', i.activityLevel ? ACTIVITY_LEVELS[i.activityLevel] : null],
      ['Horas de sueño', i.sleepHours != null ? `${i.sleepHours} h` : null],
      ['Estrés (1 a 10)', i.stressLevel != null ? String(i.stressLevel) : null],
    ],
    meals: [
      ['Comidas al día', i.mealsPerDay != null ? String(i.mealsPerDay) : null],
      ['Agua al día', i.waterIntakeL != null ? `${i.waterIntakeL} L` : null],
    ],
    habits: [
      ['Tabaco', i.smoking ? SMOKING_LABELS[i.smoking] : null],
      ['Alcohol', i.alcohol ? ALCOHOL_LABELS[i.alcohol] : null],
    ],
    notes: [
      ['Preferencias de comida', i.foodPreferences],
      ['Observaciones', i.observations],
      ...(fields.data ?? [])
        .filter((f) => i.customFields[f.key] !== undefined && i.customFields[f.key] !== '')
        .map((f) => [f.label, `${String(i.customFields[f.key])}${f.unit ? ` ${f.unit}` : ''}`] as [string, string]),
    ],
  };

  return (
    <>
      {editing && (
        <IntakeForm
          clientId={clientId}
          intake={i}
          onDone={(finished) => {
            setEditing(false);
            if (finished) setNext({ added: 0, round: 0 });
          }}
        />
      )}
      {next && (
        <ConditionForm
          key={next.round}
          clientId={clientId}
          chained
          another={{ added: next.added, onAnother: () => setNext((n) => n && { added: n.added + 1, round: n.round + 1 }) }}
          onDone={() => setNext(null)}
        />
      )}
      <Card className="overflow-hidden">
        <CardHeader className="flex flex-row items-center gap-4 space-y-0 bg-linear-to-br from-accent-soft via-info-soft/50 to-violet-soft/40">
          <ProgressRing value={done / parts.length} label="Hábitos anotados" />
          <div className="min-w-0 flex-1">
            <CardTitle>Objetivos y hábitos</CardTitle>
            <p className="text-sm text-muted-foreground">
              {done === parts.length ? 'Todo anotado.' : done === 0 ? 'Cinco pasos cortos para conocer su día a día.' : `${done} de ${parts.length} partes anotadas.`}
            </p>
          </div>
          {editable && (
            <Button variant={done === 0 ? 'default' : 'outline'} size="sm" onClick={() => setEditing(true)}>
              <Pencil className="size-4" aria-hidden />
              {done === 0 ? 'Completar' : 'Editar'}
            </Button>
          )}
        </CardHeader>
        <CardContent className="pt-4">
          <ul className="stagger grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {parts.map((p) => {
              const rows = (byPart[p.key] ?? []).filter(([, value]) => value);
              return (
                <li key={p.key} className={cn('flex gap-3 rounded-xl border p-3', p.done ? 'bg-card' : 'border-dashed bg-muted/30')}>
                  <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg', p.done ? p.tone : 'bg-muted text-muted-foreground')}>
                    <p.icon aria-hidden className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{p.title}</p>
                    {rows.length === 0 ? (
                      <p className="text-sm text-muted-foreground">Sin anotar</p>
                    ) : (
                      <dl className="mt-1 space-y-1">
                        {rows.map(([label, value]) => (
                          <div key={label}>
                            <dt className="text-xs text-muted-foreground">{label}</dt>
                            <dd className="whitespace-pre-line break-words text-sm">{value}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {i.updatedAt && <p className="mt-4 text-xs text-muted-foreground">Actualizado el {formatDateTime(i.updatedAt)}</p>}
        </CardContent>
      </Card>
    </>
  );
}

const options = <K extends string>(labels: Record<K, string>, icons?: Partial<Record<K, LucideIcon>>) =>
  (Object.keys(labels) as K[]).map((k) => ({ value: k, label: labels[k], icon: icons?.[k] }));

function IntakeForm({ clientId, intake, onDone }: { clientId: string; intake: Intake; onDone: (finished: boolean) => void }) {
  const qc = useQueryClient();
  // Se guardó desde el último paso (no con «Guardar ahora» a medio camino).
  const finished = useRef(false);
  const fields = useCustomFieldsFor('client_intake');
  const [values, setValues] = useState<Values>(() => toValues(intake));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (body: unknown) => api<Intake>(`/clients/${clientId}/intake`, { method: 'PUT', body }),
    onSuccess: (saved) => {
      qc.setQueryData(recordKeys.intake(clientId), saved);
      const complete = PARTS.every((p) => partDone(p.key, toValues(saved)));
      const then = finished.current ? 'Sigue: condiciones y antecedentes.' : undefined;
      celebrate(
        complete
          ? { title: '¡Hábitos completos!', description: then ?? 'Ya está todo lo que hace falta para armar su plan.', big: true }
          : { title: 'Hábitos guardados', description: then },
      );
      onDone(finished.current);
    },
  });
  const all = { ...fieldErrorsOf(save.error), ...errors };
  const set = <K extends keyof Values>(key: K, value: Values[K]) => setValues((v) => ({ ...v, [key]: value }));
  const text = (key: keyof Values) => ({
    id: key,
    value: values[key] as string,
    'aria-invalid': !!all[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => set(key, e.target.value as never),
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    finished.current = ((e.nativeEvent as SubmitEvent).submitter as HTMLElement | null)?.dataset.final !== undefined;
    const payload = {
      ...values,
      activityLevel: values.activityLevel || null,
      smoking: values.smoking || null,
      alcohol: values.alcohol || null,
    };
    const parsed = intakeInputSchema.safeParse(payload);
    const next: Record<string, string> = parsed.success ? {} : zodFieldErrors(parsed.error);
    const custom = validateCustomFields(fields.data ?? [], values.customFields, { partial: false });
    if (!custom.ok) for (const [k, m] of Object.entries(custom.errors)) next[`customFields.${k}`] = m;
    setErrors(next);
    if (parsed.success && custom.ok) save.mutate(parsed.data);
  }

  const water = Number(values.waterIntakeL.replace(',', '.'));
  const content: Record<string, React.ReactNode> = {
    goals: (
      <>
        <FormField id="goals" label="¿Qué quiere lograr?" group error={all.goals} hint="Podés elegir varios.">
          <MultiChips name="goals" options={options(GOALS)} value={values.goals} onChange={(g) => set('goals', g)} />
        </FormField>
        <FormField id="goalNotes" label="Sobre los objetivos" error={all.goalNotes}>
          <Textarea {...text('goalNotes')} placeholder="Por ejemplo: quiere llegar a su boda en junio con más energía" />
        </FormField>
      </>
    ),
    activity: (
      <>
        <FormField id="activityLevel" label="Actividad física" group error={all.activityLevel}>
          <ChoiceTiles
            name="activityLevel"
            columns="sm:grid-cols-1"
            size="sm"
            options={(Object.keys(ACTIVITY_LEVELS) as Array<keyof typeof ACTIVITY_LEVELS>).map((k) => {
              const [label, more] = ACTIVITY_LEVELS[k].split(' (');
              return { value: k, label: label ?? ACTIVITY_LEVELS[k], description: more?.replace(/\)$/, ''), icon: ACTIVITY_LOOK[k], tone: 'bg-info-soft text-info-soft-foreground' };
            })}
            value={values.activityLevel}
            onChange={(a) => set('activityLevel', a)}
          />
        </FormField>
        <FormField id="sleepHours" label="Horas de sueño" error={all.sleepHours}>
          <NumberStepper id="sleepHours" value={values.sleepHours} onChange={(x) => set('sleepHours', x)} step={0.5} min={0} max={24} decimals={1} start={7} unit="h" invalid={!!all.sleepHours} />
        </FormField>
        <FormField id="stressLevel" label="Estrés" group error={all.stressLevel}>
          <ScalePicker name="stressLevel" value={values.stressLevel} onChange={(x) => set('stressLevel', x)} low="Tranquilo" high="Muy estresado" invalid={!!all.stressLevel} />
        </FormField>
      </>
    ),
    meals: (
      <>
        <FormField id="mealsPerDay" label="Comidas al día" error={all.mealsPerDay}>
          <NumberStepper id="mealsPerDay" value={values.mealsPerDay} onChange={(x) => set('mealsPerDay', x)} min={1} max={12} start={3} invalid={!!all.mealsPerDay} />
        </FormField>
        <FormField id="waterIntakeL" label="Agua al día" error={all.waterIntakeL} hint="Cada vaso es un cuarto de litro.">
          <NumberStepper id="waterIntakeL" value={values.waterIntakeL} onChange={(x) => set('waterIntakeL', x)} step={0.25} min={0} max={10} decimals={2} start={1.5} unit="L" invalid={!!all.waterIntakeL} />
        </FormField>
        <div aria-hidden className="flex flex-wrap gap-1.5 rounded-xl bg-info-soft/60 p-3">
          {Array.from({ length: 12 }, (_, k) => (
            <GlassWater
              key={k}
              className={cn('size-6 transition-all duration-300', k < Math.round((Number.isNaN(water) ? 0 : water) * 4) ? 'scale-110 text-info-soft-foreground' : 'text-info-soft-foreground/25')}
              style={{ transitionDelay: `${k * 25}ms` }}
            />
          ))}
        </div>
      </>
    ),
    habits: (
      <>
        <FormField id="smoking" label="Tabaco" group error={all.smoking}>
          <ChoiceChips name="smoking" options={options(SMOKING_LABELS, { yes: Cigarette })} value={values.smoking as keyof typeof SMOKING_LABELS | ''} onChange={(x) => set('smoking', x)} />
        </FormField>
        <FormField id="alcohol" label="Alcohol" group error={all.alcohol}>
          <ChoiceChips name="alcohol" options={options(ALCOHOL_LABELS, { frequent: Wine })} value={values.alcohol as keyof typeof ALCOHOL_LABELS | ''} onChange={(x) => set('alcohol', x)} />
        </FormField>
        {(values.smoking || values.alcohol) && (
          <Button type="button" variant="link" className="h-auto p-0" onClick={() => setValues((v) => ({ ...v, smoking: '', alcohol: '' }))}>
            Dejar sin indicar
          </Button>
        )}
      </>
    ),
    notes: (
      <>
        <FormField id="foodPreferences" label="Preferencias de comida" hint="Lo que le gusta y lo que no." error={all.foodPreferences}>
          <Textarea {...text('foodPreferences')} placeholder="Por ejemplo: le encanta el gallo pinto, no come hígado" />
        </FormField>
        <FormField id="observations" label="Observaciones" error={all.observations}>
          <Textarea {...text('observations')} />
        </FormField>
        {!!fields.data?.length && (
          <FormBlock title="Datos de su organización" icon={NotebookPen}>
            <CustomFieldInputs
              definitions={fields.data}
              values={values.customFields}
              errors={all}
              onChange={(key, value) =>
                setValues((v) => ({
                  ...v,
                  customFields: { ...v.customFields, [key]: value },
                }))
              }
            />
          </FormBlock>
        )}
      </>
    ),
  };

  const steps: SheetStep[] = PARTS.map((p) => ({
    key: p.key,
    title: p.title,
    icon: p.icon,
    done: partDone(p.key, values),
    hasError: p.fields.some((f) => all[f]) || (p.key === 'notes' && Object.keys(all).some((k) => k.startsWith('customFields.'))),
    content: content[p.key],
  }));

  return (
    <FormSheet
      onClose={() => onDone(false)}
      onSubmit={submit}
      submitLabel="Guardar y seguir"
      submitIcon={ArrowRight}
      icon={Target}
      tone="bg-violet-soft text-violet-soft-foreground"
      eyebrow="Expediente"
      title="Objetivos y hábitos"
      description="Andá paso a paso; podés guardar en cualquier momento."
      steps={steps}
      pending={save.isPending}
      error={save.error?.message}
    />
  );
}
