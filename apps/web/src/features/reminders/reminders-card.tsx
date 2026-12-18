import { MANUAL_REMINDER_TYPES, REMINDER_ITEM_LABELS, type ReminderRule, type ReminderUpdate, WEEKDAY_SHORT_LABELS } from '@sn/shared';
import { type FormEvent, useState } from 'react';
import { FormField } from '@/components/form-field';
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
              'size-8 rounded-full border text-xs font-medium disabled:opacity-50',
              on ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card text-muted-foreground',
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

function NewReminderForm({ run, pending, error }: { run: (a: ReminderAction) => void; pending: boolean; error: unknown }) {
  const [itemType, setItemType] = useState<(typeof MANUAL_REMINDER_TYPES)[number]>('water');
  const [title, setTitle] = useState('Tomar agua');
  const [timeOfDay, setTime] = useState('10:00');
  const [daysOfWeek, setDays] = useState(127);
  const fields = fieldErrorsOf(error);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run({ kind: 'create', body: { itemType, title, timeOfDay, daysOfWeek, graceMinutes: 0, isActive: true } });
  };
  return (
    <form onSubmit={submit} className="space-y-3 border-t pt-4">
      <p className="text-sm font-medium">Agregar un recordatorio</p>
      <div className="grid gap-3 sm:grid-cols-[auto_1fr_auto]">
        <FormField id="rem-type" label="Tipo">
          <Select
            id="rem-type"
            value={itemType}
            onChange={(e) => {
              const t = e.target.value as typeof itemType;
              setItemType(t);
              if (t === 'water' && !title) setTitle('Tomar agua');
              if (t === 'custom' && title === 'Tomar agua') setTitle('');
            }}
          >
            {MANUAL_REMINDER_TYPES.map((t) => (
              <option key={t} value={t}>
                {REMINDER_ITEM_LABELS[t]}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id="rem-title" label="Qué" error={fields.title}>
          <Input id="rem-title" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} aria-invalid={!!fields.title} />
        </FormField>
        <FormField id="rem-time" label="Hora" error={fields.timeOfDay}>
          <Input id="rem-time" type="time" className="w-32" value={timeOfDay} onChange={(e) => setTime(e.target.value)} />
        </FormField>
      </div>
      <DaysPicker idPrefix="nuevo" value={daysOfWeek} onChange={setDays} />
      <Button type="submit" disabled={pending}>
        Agregar
      </Button>
    </form>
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
          <p className="text-sm text-muted-foreground">Todavía no hay recordatorios. Aparecen solos cuando el plan o la rutina tienen comidas o sesiones con hora.</p>
        ) : (
          <ul className="divide-y">
            {rules.map((r) => (
              <RuleRow key={`${r.id}-${r.timeOfDay}`} rule={r} editable={editable} run={run} pending={actions.isPending} />
            ))}
          </ul>
        )}
        {editable && <NewReminderForm run={run} pending={actions.isPending} error={actions.error} />}
      </CardContent>
    </Card>
  );
}
