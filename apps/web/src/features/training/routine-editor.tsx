import { type Exercise, type Routine, type RoutineContent, routineContentSchema, WEEKDAY_BITS } from '@sn/shared';
import { useState } from 'react';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useDebounced } from '@/features/nutrition/queries';
import { fieldErrorsOf } from '@/lib/api';
import { cn } from '@/lib/cn';
import { zodFieldErrors } from '@/lib/zod-errors';
import { useExerciseSearch } from './queries';

// -----------------------------------------------------------------------------
// Borrador en pantalla
// -----------------------------------------------------------------------------

interface ExerciseDraft {
  key: string;
  exerciseId: string;
  exerciseName: string;
  blockLabel: string;
  sets: string;
  reps: string;
  load: string;
  restSeconds: string;
  tempo: string;
  notes: string;
}
interface SessionDraft {
  key: string;
  name: string;
  daysOfWeek: number;
  scheduledTime: string;
  focus: string;
  notes: string;
  exercises: ExerciseDraft[];
}
interface Draft {
  name: string;
  goal: string;
  validFrom: string;
  validTo: string;
  notes: string;
  sessions: SessionDraft[];
}

let seq = 0;
/** Lista con dos posiciones intercambiadas. */
function swap<T>(list: T[], i: number, j: number): T[] {
  const next = [...list];
  const a = next[i];
  const b = next[j];
  if (a === undefined || b === undefined) return list;
  next[i] = b;
  next[j] = a;
  return next;
}
const nextKey = () => `r${++seq}`;
const s = (v: string | number | null | undefined) => (v == null ? '' : String(v));

function draftOf(r: Routine): Draft {
  return {
    name: r.name,
    goal: s(r.goal),
    validFrom: s(r.validFrom),
    validTo: s(r.validTo),
    notes: s(r.notes),
    sessions: r.sessions.map((x) => ({
      key: nextKey(),
      name: x.name,
      daysOfWeek: x.daysOfWeek,
      scheduledTime: s(x.scheduledTime),
      focus: s(x.focus),
      notes: s(x.notes),
      exercises: x.exercises.map((e) => ({
        key: nextKey(),
        exerciseId: e.exerciseId,
        exerciseName: e.exerciseName,
        blockLabel: s(e.blockLabel),
        sets: s(e.sets),
        reps: s(e.reps),
        load: s(e.load),
        restSeconds: s(e.restSeconds),
        tempo: s(e.tempo),
        notes: s(e.notes),
      })),
    })),
  };
}

function contentOf(d: Draft, withDates: boolean): unknown {
  return {
    name: d.name,
    goal: d.goal,
    validFrom: withDates ? d.validFrom : '',
    validTo: withDates ? d.validTo : '',
    notes: d.notes,
    sessions: d.sessions.map((x) => ({
      name: x.name,
      daysOfWeek: x.daysOfWeek,
      scheduledTime: x.scheduledTime,
      focus: x.focus,
      notes: x.notes,
      exercises: x.exercises.map((e) => ({
        exerciseId: e.exerciseId,
        blockLabel: e.blockLabel,
        sets: e.sets,
        reps: e.reps,
        load: e.load,
        restSeconds: e.restSeconds,
        tempo: e.tempo,
        notes: e.notes,
      })),
    })),
  };
}

function DaysPicker({ id, value, onChange }: { id: string; value: number; onChange: (v: number) => void }) {
  const names = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
  return (
    <fieldset id={id} className="flex flex-wrap gap-1">
      <legend className="sr-only">Días</legend>
      {WEEKDAY_BITS.map((bit, i) => {
        const on = (value & bit) !== 0;
        return (
          <button
            key={bit}
            type="button"
            aria-pressed={on}
            title={names[i]}
            onClick={() => onChange(on ? value & ~bit : value | bit)}
            className={cn('size-9 rounded-md border text-sm', on ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-muted-foreground')}
          >
            {['L', 'K', 'M', 'J', 'V', 'S', 'D'][i]}
          </button>
        );
      })}
    </fieldset>
  );
}

// -----------------------------------------------------------------------------
// Editor
// -----------------------------------------------------------------------------

interface RoutineEditorProps {
  routine: Routine;
  kind: 'client' | 'template';
  onSave: (content: RoutineContent) => Promise<Routine>;
  onClose: () => void;
}

/** Editor de una rutina en borrador o de una plantilla. Se guarda completa. */
export function RoutineEditor({ routine, kind, onSave, onClose }: RoutineEditorProps) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(routine));
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const update = (fn: (d: Draft) => Draft) => {
    setDraft(fn);
    setDirty(true);
    setMessage(null);
  };
  const setField = <K extends keyof Draft>(k: K, v: Draft[K]) => update((d) => ({ ...d, [k]: v }));
  const setSession = (key: string, fn: (x: SessionDraft) => SessionDraft) =>
    update((d) => ({ ...d, sessions: d.sessions.map((x) => (x.key === key ? fn(x) : x)) }));
  const moveSession = (key: string, dir: -1 | 1) =>
    update((d) => {
      const i = d.sessions.findIndex((x) => x.key === key);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= d.sessions.length) return d;
      return { ...d, sessions: swap(d.sessions, i, j) };
    });

  const save = async () => {
    const parsed = routineContentSchema.safeParse(contentOf(draft, kind === 'client'));
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      setMessage({ tone: 'error', text: 'Revisá los datos marcados.' });
      return;
    }
    setSaving(true);
    try {
      await onSave(parsed.data);
      setErrors({});
      setDirty(false);
      setMessage({ tone: 'info', text: 'Cambios guardados.' });
    } catch (err) {
      setErrors(fieldErrorsOf(err));
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : 'No se pudo guardar.' });
    } finally {
      setSaving(false);
    }
  };
  const close = () => {
    if (dirty && !window.confirm('Tenés cambios sin guardar. ¿Cerrar de todos modos?')) return;
    onClose();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{kind === 'template' ? 'Editar plantilla de rutina' : 'Editar borrador de rutina'}</h2>
        <div className="flex gap-2">
          <Button variant="outline" onClick={close}>
            Cerrar
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar'}
          </Button>
        </div>
      </div>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {dirty && !message && <p className="text-sm text-muted-foreground">Hay cambios sin guardar.</p>}
      {errors.sessions && <Alert>{errors.sessions}</Alert>}

      <Card>
        <CardHeader>
          <CardTitle>Datos de la rutina</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField id="routine-name" label="Nombre" error={errors.name}>
            <Input id="routine-name" value={draft.name} onChange={(e) => setField('name', e.target.value)} aria-invalid={!!errors.name} />
          </FormField>
          <FormField id="routine-goal" label="Objetivo (opcional)" error={errors.goal}>
            <Input id="routine-goal" placeholder="Fuerza, hipertrofia, acondicionamiento…" value={draft.goal} onChange={(e) => setField('goal', e.target.value)} />
          </FormField>
          {kind === 'client' && (
            <>
              <FormField id="routine-from" label="Desde (opcional)" error={errors.validFrom}>
                <Input id="routine-from" type="date" value={draft.validFrom} onChange={(e) => setField('validFrom', e.target.value)} />
              </FormField>
              <FormField id="routine-to" label="Hasta (opcional)" error={errors.validTo}>
                <Input id="routine-to" type="date" value={draft.validTo} onChange={(e) => setField('validTo', e.target.value)} />
              </FormField>
            </>
          )}
          <div className="sm:col-span-2">
            <FormField id="routine-notes" label="Indicaciones generales (opcional)" error={errors.notes}>
              <Textarea id="routine-notes" rows={3} value={draft.notes} onChange={(e) => setField('notes', e.target.value)} />
            </FormField>
          </div>
        </CardContent>
      </Card>

      {draft.sessions.map((x, i) => (
        <SessionEditor
          key={x.key}
          session={x}
          index={i}
          count={draft.sessions.length}
          errors={errors}
          onChange={(fn) => setSession(x.key, fn)}
          onMove={(dir) => moveSession(x.key, dir)}
          onRemove={() => {
            if (x.exercises.length === 0 || window.confirm(`¿Quitar la sesión «${x.name || 'sin nombre'}»?`)) {
              update((d) => ({ ...d, sessions: d.sessions.filter((y) => y.key !== x.key) }));
            }
          }}
        />
      ))}

      <Button
        variant="outline"
        disabled={draft.sessions.length >= 14}
        onClick={() =>
          update((d) => ({
            ...d,
            sessions: [
              ...d.sessions,
              { key: nextKey(), name: `Sesión ${String.fromCharCode(65 + d.sessions.length)}`, daysOfWeek: 0, scheduledTime: '', focus: '', notes: '', exercises: [] },
            ],
          }))
        }
      >
        Agregar sesión
      </Button>
      <p className="text-xs text-muted-foreground">
        Elegí los días de cada sesión para que cuente en el cumplimiento. Una sesión sin días es libre: el cliente la registra cuando la hace.
      </p>
    </div>
  );
}

function SessionEditor({
  session: x,
  index: si,
  count,
  errors,
  onChange,
  onMove,
  onRemove,
}: {
  session: SessionDraft;
  index: number;
  count: number;
  errors: Record<string, string>;
  onChange: (fn: (x: SessionDraft) => SessionDraft) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const base = `sessions.${si}`;
  const setEx = (key: string, patch: Partial<ExerciseDraft>) => onChange((y) => ({ ...y, exercises: y.exercises.map((e) => (e.key === key ? { ...e, ...patch } : e)) }));
  const moveEx = (key: string, dir: -1 | 1) =>
    onChange((y) => {
      const i = y.exercises.findIndex((e) => e.key === key);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= y.exercises.length) return y;
      return { ...y, exercises: swap(y.exercises, i, j) };
    });
  const add = (ex: Exercise) =>
    onChange((y) => ({
      ...y,
      exercises: [
        ...y.exercises,
        { key: nextKey(), exerciseId: ex.id, exerciseName: ex.name, blockLabel: '', sets: '3', reps: '10', load: '', restSeconds: '60', tempo: '', notes: '' },
      ],
    }));

  const field = (e: ExerciseDraft, ei: number, k: keyof ExerciseDraft, label: string, opts: { placeholder?: string; numeric?: boolean } = {}) => {
    const id = `${base}.exercises.${ei}.${k}`;
    return (
      <FormField id={id} label={label} error={errors[id]}>
        <Input
          id={id}
          inputMode={opts.numeric ? 'numeric' : undefined}
          placeholder={opts.placeholder}
          value={e[k]}
          onChange={(ev) => setEx(e.key, { [k]: ev.target.value })}
          aria-invalid={!!errors[id]}
        />
      </FormField>
    );
  };

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>{x.name || `Sesión ${si + 1}`}</CardTitle>
        <div className="flex gap-1">
          <Button variant="ghost" size="sm" disabled={si === 0} onClick={() => onMove(-1)} aria-label="Subir sesión">
            ↑
          </Button>
          <Button variant="ghost" size="sm" disabled={si === count - 1} onClick={() => onMove(1)} aria-label="Bajar sesión">
            ↓
          </Button>
          <Button variant="ghost" size="sm" onClick={onRemove}>
            Quitar
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id={`${base}.name`} label="Nombre" error={errors[`${base}.name`]}>
            <Input id={`${base}.name`} value={x.name} onChange={(e) => onChange((y) => ({ ...y, name: e.target.value }))} />
          </FormField>
          <FormField id={`${base}.focus`} label="Enfoque (opcional)" error={errors[`${base}.focus`]}>
            <Input id={`${base}.focus`} placeholder="Tren inferior, empuje…" value={x.focus} onChange={(e) => onChange((y) => ({ ...y, focus: e.target.value }))} />
          </FormField>
          <FormField id={`${base}.daysOfWeek`} label="Días" error={errors[`${base}.daysOfWeek`]}>
            <DaysPicker id={`${base}.daysOfWeek`} value={x.daysOfWeek} onChange={(v) => onChange((y) => ({ ...y, daysOfWeek: v }))} />
          </FormField>
          <FormField id={`${base}.scheduledTime`} label="Hora (opcional)" error={errors[`${base}.scheduledTime`]}>
            <Input id={`${base}.scheduledTime`} type="time" value={x.scheduledTime} onChange={(e) => onChange((y) => ({ ...y, scheduledTime: e.target.value }))} />
          </FormField>
          <div className="sm:col-span-2">
            <FormField id={`${base}.notes`} label="Indicaciones de la sesión (opcional)" error={errors[`${base}.notes`]}>
              <Textarea id={`${base}.notes`} rows={2} value={x.notes} onChange={(e) => onChange((y) => ({ ...y, notes: e.target.value }))} />
            </FormField>
          </div>
        </div>

        {errors[`${base}.exercises`] && <Alert>{errors[`${base}.exercises`]}</Alert>}
        <ol className="space-y-3">
          {x.exercises.map((e, ei) => (
            <li key={e.key} className="space-y-2 rounded-md border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">
                  {ei + 1}. {e.exerciseName}
                </p>
                <div className="flex gap-1">
                  <Button variant="ghost" size="sm" disabled={ei === 0} onClick={() => moveEx(e.key, -1)} aria-label="Subir ejercicio">
                    ↑
                  </Button>
                  <Button variant="ghost" size="sm" disabled={ei === x.exercises.length - 1} onClick={() => moveEx(e.key, 1)} aria-label="Bajar ejercicio">
                    ↓
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => onChange((y) => ({ ...y, exercises: y.exercises.filter((z) => z.key !== e.key) }))}>
                    Quitar
                  </Button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                {field(e, ei, 'blockLabel', 'Bloque', { placeholder: 'A1' })}
                {field(e, ei, 'sets', 'Series', { numeric: true })}
                {field(e, ei, 'reps', 'Repeticiones', { placeholder: '10-12' })}
                {field(e, ei, 'load', 'Carga', { placeholder: '20 kg' })}
                {field(e, ei, 'restSeconds', 'Descanso (s)', { numeric: true })}
                {field(e, ei, 'tempo', 'Tempo', { placeholder: '3-1-1' })}
              </div>
              {field(e, ei, 'notes', 'Indicaciones (opcional)')}
            </li>
          ))}
        </ol>
        {x.exercises.length < 30 && <ExercisePicker onPick={add} />}
      </CardContent>
    </Card>
  );
}

/** Buscador de ejercicios para agregar a una sesión. */
function ExercisePicker({ onPick }: { onPick: (e: Exercise) => void }) {
  const [q, setQ] = useState('');
  const term = useDebounced(q.trim());
  const results = useExerciseSearch({ q: term, limit: 8, enabled: term.length > 0 });
  const items = results.data?.pages[0]?.items ?? [];
  return (
    <div className="space-y-2">
      <Input aria-label="Agregar ejercicio" placeholder="Agregar ejercicio: buscá por nombre…" value={q} onChange={(e) => setQ(e.target.value)} />
      {term && results.isFetching && items.length === 0 && <p className="text-sm text-muted-foreground">Buscando…</p>}
      {term && results.data && items.length === 0 && <p className="text-sm text-muted-foreground">No hay ejercicios con ese nombre.</p>}
      {term && items.length > 0 && (
        <ul className="divide-y rounded-md border">
          {items.map((ex) => (
            <li key={ex.id}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-muted/60"
                onClick={() => {
                  onPick(ex);
                  setQ('');
                }}
              >
                <span>{ex.name}</span>
                <span className="text-xs text-muted-foreground">{ex.primaryMuscleGroup?.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
