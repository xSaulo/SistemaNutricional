import { MANUAL_REMINDER_TYPES, REMINDER_ITEM_LABELS, type ReminderRule, type ReminderUpdate, WEEKDAY_SHORT_LABELS } from '@sn/shared';
import { type FormEvent, useState } from 'react';
import { Bell, BellPlus, GlassWater } from 'lucide-react';
import { EmptyState } from '@/components/empty-state';
import { FormField } from '@/components/form-field';
import { celebrate } from '@/components/form/celebrate';
import { ChoiceTiles } from '@/components/form/choices';
import { FormSheet } from '@/components/form/form-sheet';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { fieldErrorsOf } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { type ReminderAction, useReminderActions, useReminders } from '@/features/notifications/queries';
import { Loading } from '@/components/loading';

const WEEKDAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const GRACE_OPTIONS = [
  { value: 0, label: 'A la hora' },
  { value: 15, label: 'Si a los 15 min no lo marcó' },
  { value: 30, label: 'Si a los 30 min no lo marcó' },
  { value: 60, label: 'Si a la hora no lo marcó' },
  { value: 120, label: 'Si a las 2 horas no lo marcó' },
];

function DaysPicker({ value, onChange, disabled, idPrefix }: { value: number; onChange: (mask: number) => void; disabled?: boolean; idPrefix: string }) {
  return (
    <div className="flex gap-1" role="group" aria-label="Días">
      {WEEKDAY_SHORT_LABELS.map((l, i) => {
        const on = (value & (1 << i)) !== 0;
        return (
          <button
            key={`${idPrefix}-${i}`}
            type="button"
            aria-pressed={on}
            aria-label={WEEKDAY_NAMES[i]}
            disabled={disabled}
            onClick={() => {
              const next = value ^ (1 << i);
              if (next > 0) onChange(next);
            }}
            className={cn(
              'size-9 rounded-full border text-xs font-semibold transition-[background-color,border-color,color,transform] duration-200 active:scale-90 disabled:opacity-50',
              on ? 'border-primary bg-primary text-primary-foreground shadow-sm' : 'border-input bg-card text-muted-foreground hover:border-primary/50',
            )}
          >
            {l}
          </button>
        );
      })}
    </div>
  );
}

function RuleRow({ rule, editable, run, pending }: { rule: ReminderRule; editable: boolean; run: (a: ReminderAction) => void; pending: boolean }) {
  const [time, setTime] = useState(rule.timeOfDay);
  const update = (body: ReminderUpdate) => run({ kind: 'update', id: rule.id, body });
  return (
    <li className={cn('space-y-3 py-4', !rule.isActive && 'opacity-70')}>
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium">{rule.title}</p>
          <p className="text-xs text-muted-foreground">
            {REMINDER_ITEM_LABELS[rule.itemType]}
            {rule.source === 'plan' ? ' · del plan' : ''}
            {rule.isActive && rule.nextFireAt ? ` · próximo: ${formatDateTime(rule.nextFireAt)}` : ''}
          </p>
        </div>
        {!rule.isActive && <Badge>Apagado</Badge>}
        {editable && (
          <Button variant="outline" size="sm" disabled={pending} onClick={() => update({ isActive: !rule.isActive })}>
            {rule.isActive ? 'Apagar' : 'Encender'}
          </Button>
        )}
      </div>
      {editable && rule.isActive && (
        <div className="flex flex-wrap items-center gap-3">
          <Input
            type="time"
            aria-label={`Hora de ${rule.title}`}
            className="w-32"
            value={time}
            disabled={pending}
            onChange={(e) => setTime(e.target.value)}
            onBlur={() => time && time !== rule.timeOfDay && update({ timeOfDay: time })}
          />
          <DaysPicker idPrefix={rule.id} value={rule.daysOfWeek} disabled={pending} onChange={(daysOfWeek) => update({ daysOfWeek })} />
          {rule.itemType !== 'custom' && (
            <Select
              aria-label={`Cuándo avisar ${rule.title}`}
              className="w-auto"
              value={String(rule.graceMinutes)}
              disabled={pending}
              onChange={(e) => update({ graceMinutes: Number(e.target.value) })}
            >
              {[...GRACE_OPTIONS, ...(GRACE_OPTIONS.some((g) => g.value === rule.graceMinutes) ? [] : [{ value: rule.graceMinutes, label: `${rule.graceMinutes} min después` }])].map(
                (g) => (
                  <option key={g.value} value={g.value}>
                    {g.label}
                  </option>
                ),
              )}
            </Select>
          )}
          {rule.source === 'manual' && (
            <Button variant="ghost" size="sm" disabled={pending} onClick={() => run({ kind: 'remove', id: rule.id })}>
              Borrar
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

const QUICK_TIMES = ['07:00', '10:00', '13:00', '16:00', '20:00'];
const SUGGESTIONS = ['Tomar agua', 'Caminar 20 minutos', 'Tomar el suplemento', 'Preparar la merienda'];

function NewReminderForm({ run, pending, error, onClose }: { run: (a: ReminderAction, onSuccess: () => void) => void; pending: boolean; error: unknown; onClose: () => void }) {
  const [itemType, setItemType] = useState<(typeof MANUAL_REMINDER_TYPES)[number]>('water');
  const [title, setTitle] = useState('Tomar agua');
  const [timeOfDay, setTime] = useState('10:00');
  const [daysOfWeek, setDays] = useState(127);
  const fields = fieldErrorsOf(error);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run({ kind: 'create', body: { itemType, title, timeOfDay, daysOfWeek, graceMinutes: 0, isActive: true } }, () => {
      celebrate({ title: 'Recordatorio listo', description: `${title} a las ${timeOfDay}.` });
      onClose();
    });
  };
  const unknown = error && !Object.keys(fields).length ? (error as Error).message : null;
  return (
    <FormSheet
      onClose={onClose}
      onSubmit={submit}
      icon={BellPlus}
      tone="bg-info-soft text-info-soft-foreground"
      eyebrow="Recordatorios"
      title="Nuevo recordatorio"
      description="Llega como aviso a la hora elegida, los días marcados."
      pending={pending}
      error={unknown}
      submitLabel="Agregar"
    >
      <FormField id="rem-type" label="Tipo" group>
        <ChoiceTiles
          name="rem-type"
          columns="grid-cols-2"
          options={MANUAL_REMINDER_TYPES.map((t) => ({ value: t, label: REMINDER_ITEM_LABELS[t], icon: t === 'water' ? GlassWater : Bell, tone: t === 'water' ? 'bg-info-soft text-info-soft-foreground' : 'bg-violet-soft text-violet-soft-foreground' }))}
          value={itemType}
          onChange={(t) => {
            setItemType(t);
            if (t === 'water' && !title) setTitle('Tomar agua');
            if (t === 'custom' && title === 'Tomar agua') setTitle('');
          }}
        />
      </FormField>
      <FormField id="rem-title" label="Qué" error={fields.title}>
        <Input id="rem-title" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} aria-invalid={!!fields.title} />
        <QuickPicks values={SUGGESTIONS} current={title} onPick={setTitle} />
      </FormField>
      <FormField id="rem-time" label="Hora" error={fields.timeOfDay}>
        <Input id="rem-time" type="time" className="sm:w-40" value={timeOfDay} onChange={(e) => setTime(e.target.value)} />
        <QuickPicks values={QUICK_TIMES} current={timeOfDay} onPick={setTime} />
      </FormField>
      <FormField id="rem-days" label="Días" group hint={daysOfWeek === 127 ? 'Todos los días.' : undefined}>
        <DaysPicker idPrefix="nuevo" value={daysOfWeek} onChange={setDays} />
      </FormField>
    </FormSheet>
  );
}

function QuickPicks({ values, current, onPick }: { values: string[]; current: string; onPick: (v: string) => void }) {
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {values.map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => onPick(v)}
          className={cn(
            'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
            current === v ? 'border-primary bg-secondary text-primary' : 'text-muted-foreground hover:border-primary/40 hover:text-foreground',
          )}
        >
          {v}
        </button>
      ))}
    </div>
  );
}

/**
 * Recordatorios del cliente. Con `clientId` es la vista del equipo; sin él,
 * la del propio cliente en su portal.
 */
export function RemindersCard({ clientId, editable }: { clientId: string | null; editable: boolean }) {
  const list = useReminders(clientId);
  const actions = useReminderActions(clientId);
  const rules = list.data?.rules ?? [];
  const run = (a: ReminderAction) => actions.mutate(a);
  const [adding, setAdding] = useState(false);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Recordatorios</CardTitle>
        <CardDescription>
          {clientId
            ? 'Los de comidas, suplementos y entrenamiento salen del plan y la rutina vigentes que tienen hora. Si el cliente ya marcó la casilla, no se le avisa.'
            : 'Te avisamos a la hora de cada comida, suplemento o entrenamiento con hora en tu plan. Si ya lo marcaste, no te molestamos.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {list.error && <Alert>{list.error.message}</Alert>}
        {clientId && list.data && !list.data.hasPortalAccess && (
          <Alert tone="warning">Este cliente todavía no entra a su portal, así que no recibe recordatorios. Invitalo desde el resumen.</Alert>
        )}
        {actions.error && !Object.keys(fieldErrorsOf(actions.error)).length && <Alert>{actions.error.message}</Alert>}
        {list.isLoading ? (
          <Loading />
        ) : rules.length === 0 ? (
          <EmptyState icon={Bell} title="Todavía no hay recordatorios" description="Aparecen solos cuando el plan o la rutina tienen comidas o sesiones con hora." />
        ) : (
          <ul className="divide-y">
            {rules.map((r) => (
              <RuleRow key={`${r.id}-${r.timeOfDay}`} rule={r} editable={editable} run={run} pending={actions.isPending} />
            ))}
          </ul>
        )}
        {editable && adding && (
          <NewReminderForm run={(a, onSuccess) => actions.mutate(a, { onSuccess })} pending={actions.isPending} error={actions.error} onClose={() => setAdding(false)} />
        )}
        {editable && (
          <Button
            variant="outline"
            onClick={() => {
              actions.reset();
              setAdding(true);
            }}
            className="mt-2"
          >
            <BellPlus className="size-4" aria-hidden />
            Agregar un recordatorio
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
