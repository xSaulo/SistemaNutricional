import { ACTIVITY_LEVELS, ALCOHOL_LABELS, type Goal, GOALS, type Intake, intakeInputSchema, SMOKING_LABELS, validateCustomFields } from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { CustomFieldInputs } from '@/features/clients/custom-field-inputs';
import { api, fieldErrorsOf } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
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

/** Objetivos, hábitos y preferencias del cliente. */
export function IntakeSection({ clientId, editable }: { clientId: string; editable: boolean }) {
  const intake = useIntake(clientId);
  const fields = useCustomFieldsFor('client_intake');
  const [editing, setEditing] = useState(false);

  if (intake.isPending) return <Loading />;
  if (intake.error) return <Alert>{intake.error.message}</Alert>;
  const i = intake.data;

  if (editing) return <IntakeForm clientId={clientId} intake={i} onDone={() => setEditing(false)} />;

  const rows: Array<[string, string | null]> = [
    ['Objetivos', i.goals.length ? i.goals.map((g) => GOALS[g]).join(', ') : null],
    ['Sobre los objetivos', i.goalNotes],
    ['Actividad física', i.activityLevel ? ACTIVITY_LEVELS[i.activityLevel] : null],
    ['Horas de sueño', i.sleepHours != null ? `${i.sleepHours} h` : null],
    ['Estrés (1 a 10)', i.stressLevel != null ? String(i.stressLevel) : null],
    ['Tabaco', i.smoking ? SMOKING_LABELS[i.smoking] : null],
    ['Alcohol', i.alcohol ? ALCOHOL_LABELS[i.alcohol] : null],
    ['Comidas al día', i.mealsPerDay != null ? String(i.mealsPerDay) : null],
    ['Agua al día', i.waterIntakeL != null ? `${i.waterIntakeL} L` : null],
    ['Preferencias de comida', i.foodPreferences],
    ['Observaciones', i.observations],
    ...(fields.data ?? [])
      .filter((f) => i.customFields[f.key] !== undefined && i.customFields[f.key] !== '')
      .map((f) => [f.label, `${String(i.customFields[f.key])}${f.unit ? ` ${f.unit}` : ''}`] as [string, string]),
  ];
  const filled = rows.filter(([, v]) => v);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle>Objetivos y hábitos</CardTitle>
        {editable && (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            {filled.length ? 'Editar' : 'Completar'}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {filled.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no se han anotado sus objetivos ni sus hábitos.</p>
        ) : (
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {filled.map(([label, value]) => (
              <div key={label}>
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="whitespace-pre-line break-words">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {i.updatedAt && <p className="mt-4 text-xs text-muted-foreground">Actualizado el {formatDateTime(i.updatedAt)}</p>}
      </CardContent>
    </Card>
  );
}

function IntakeForm({ clientId, intake, onDone }: { clientId: string; intake: Intake; onDone: () => void }) {
  const qc = useQueryClient();
  const fields = useCustomFieldsFor('client_intake');
  const [values, setValues] = useState<Values>(() => toValues(intake));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (body: unknown) => api<Intake>(`/clients/${clientId}/intake`, { method: 'PUT', body }),
    onSuccess: (saved) => {
      qc.setQueryData(recordKeys.intake(clientId), saved);
      onDone();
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

  return (
    <form noValidate onSubmit={submit}>
      <Card>
        <CardHeader>
          <CardTitle>Objetivos y hábitos</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {save.error && <Alert>{save.error.message}</Alert>}
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Objetivos</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {(Object.keys(GOALS) as Goal[]).map((g) => (
                <label key={g} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={values.goals.includes(g)}
                    onChange={(e) => set('goals', e.target.checked ? [...values.goals, g] : values.goals.filter((x) => x !== g))}
                  />
                  {GOALS[g]}
                </label>
              ))}
            </div>
          </fieldset>
          <FormField id="goalNotes" label="Sobre los objetivos" error={all.goalNotes}>
            <Textarea {...text('goalNotes')} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="activityLevel" label="Actividad física" error={all.activityLevel}>
              <Select {...text('activityLevel')}>
                <option value="">Sin indicar</option>
                {Object.entries(ACTIVITY_LEVELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="sleepHours" label="Horas de sueño" error={all.sleepHours}>
              <Input inputMode="decimal" {...text('sleepHours')} />
            </FormField>
            <FormField id="stressLevel" label="Estrés (1 a 10)" error={all.stressLevel}>
              <Input inputMode="numeric" {...text('stressLevel')} />
            </FormField>
            <FormField id="mealsPerDay" label="Comidas al día" error={all.mealsPerDay}>
              <Input inputMode="numeric" {...text('mealsPerDay')} />
            </FormField>
            <FormField id="waterIntakeL" label="Agua al día (litros)" error={all.waterIntakeL}>
              <Input inputMode="decimal" {...text('waterIntakeL')} />
            </FormField>
            <FormField id="smoking" label="Tabaco" error={all.smoking}>
              <Select {...text('smoking')}>
                <option value="">Sin indicar</option>
                {Object.entries(SMOKING_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="alcohol" label="Alcohol" error={all.alcohol}>
              <Select {...text('alcohol')}>
                <option value="">Sin indicar</option>
                {Object.entries(ALCOHOL_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
          <FormField id="foodPreferences" label="Preferencias de comida (lo que le gusta y lo que no)" error={all.foodPreferences}>
            <Textarea {...text('foodPreferences')} />
          </FormField>
          <FormField id="observations" label="Observaciones" error={all.observations}>
            <Textarea {...text('observations')} />
          </FormField>
          <CustomFieldInputs
            definitions={fields.data ?? []}
            values={values.customFields}
            errors={all}
            onChange={(key, value) =>
              setValues((v) => ({
                ...v,
                customFields: { ...v.customFields, [key]: value },
              }))
            }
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
