import {
  DEFAULT_ROUTINE_EXERCISE_FIELDS,
  type Exercise,
  ROUTINE_EXERCISE_FIELDS,
  type Routine,
  type RoutineContent,
  routineContentSchema,
  type RoutineExerciseField,
} from '@sn/shared';
import { Check, ChevronDown, Dumbbell, ListChecks, Plus, Search, Settings2, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { type ActiveDrag, Board, BoardBox, BoardCard, BoardColumn, DragHandle, type HandleProps, LibraryItem, moveBetween } from '@/components/board/board';
import { DaysPicker, daysLabel, EditorToolbar } from '@/components/board/editor-toolbar';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useDebounced } from '@/features/nutrition/queries';
import { fieldErrorsOf } from '@/lib/api';
import { cn } from '@/lib/cn';
import { zodFieldErrors } from '@/lib/zod-errors';
import { useExerciseSearch, useMuscleGroups, useRoutineEditorSettings, useSaveRoutineEditorSettings } from './queries';
import { prescription } from './routine-view';
import { confirmDialog } from '@/components/confirm-dialog';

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
  effort: string;
  duration: string;
  distance: string;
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
        effort: s(e.effort),
        duration: s(e.duration),
        distance: s(e.distance),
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
        effort: e.effort,
        duration: e.duration,
        distance: e.distance,
        notes: e.notes,
      })),
    })),
  };
}


/**
 * Ejercicio recién agregado. Los valores de entrada (3 × 10, 60 s) solo van en
 * los campos que la persona usa: un campo oculto no se llena solo (D162).
 */
const blankExercise = (ex: Exercise, fields: readonly RoutineExerciseField[]): ExerciseDraft => ({
  key: nextKey(),
  exerciseId: ex.id,
  exerciseName: ex.name,
  blockLabel: '',
  sets: fields.includes('sets') ? '3' : '',
  reps: fields.includes('reps') ? '10' : '',
  load: '',
  restSeconds: fields.includes('restSeconds') ? '60' : '',
  tempo: '',
  effort: '',
  duration: '',
  distance: '',
  notes: '',
});

/** Colores de las columnas, en orden (solo variables del tema). */
const TONES = [
  { dot: 'bg-primary', edge: 'border-l-primary' },
  { dot: 'bg-info-soft-foreground', edge: 'border-l-info-soft-foreground' },
  { dot: 'bg-violet-soft-foreground', edge: 'border-l-violet-soft-foreground' },
  { dot: 'bg-warning-soft-foreground', edge: 'border-l-warning-soft-foreground' },
  { dot: 'bg-attention', edge: 'border-l-attention' },
] as const;
const toneOf = (i: number) => TONES[i % TONES.length]!;

const MAX_SESSIONS = 14;
const MAX_EXERCISES = 30;

// -----------------------------------------------------------------------------
// Editor
// -----------------------------------------------------------------------------

interface RoutineEditorProps {
  routine: Routine;
  kind: 'client' | 'template';
  onSave: (content: RoutineContent) => Promise<Routine>;
  onClose: () => void;
}

/**
 * Editor de una rutina en borrador o de una plantilla, como tablero (D143):
 * la biblioteca de ejercicios a la izquierda y una columna por sesión. Los
 * ejercicios se arrastran a la sesión, se reordenan y pasan de una a otra; las
 * series y repeticiones se ajustan en la misma tarjeta. Se guarda completa.
 */
export function RoutineEditor({ routine, kind, onSave, onClose }: RoutineEditorProps) {
  const [draft, setDraft] = useState<Draft>(() => {
    const d = draftOf(routine);
    // Una rutina vacía empieza con una sesión, para tener dónde soltar.
    if (d.sessions.length === 0) d.sessions.push({ key: nextKey(), name: 'Sesión A', daysOfWeek: 0, scheduledTime: '', focus: '', notes: '', exercises: [] });
    return d;
  });
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
  const [showData, setShowData] = useState(false);
  const editorSettings = useRoutineEditorSettings();
  const fields = editorSettings.data?.exerciseFields ?? DEFAULT_ROUTINE_EXERCISE_FIELDS;

  const update = (fn: (d: Draft) => Draft) => {
    setDraft(fn);
    setDirty(true);
    setMessage(null);
  };
  const setField = <K extends keyof Draft>(k: K, v: Draft[K]) => update((d) => ({ ...d, [k]: v }));
  const setSession = (key: string, fn: (x: SessionDraft) => SessionDraft) =>
    update((d) => ({ ...d, sessions: d.sessions.map((x) => (x.key === key ? fn(x) : x)) }));

  const targetKey = draft.sessions.some((x) => x.key === target) ? target : (draft.sessions[0]?.key ?? null);

  const insert = (ex: Exercise, sessionKey: string, index?: number) =>
    update((d) => ({
      ...d,
      sessions: d.sessions.map((x) => {
        if (x.key !== sessionKey || x.exercises.length >= MAX_EXERCISES) return x;
        const exercises = [...x.exercises];
        exercises.splice(index ?? exercises.length, 0, blankExercise(ex, fields));
        return { ...x, exercises };
      }),
    }));

  const moveItem = (itemKey: string, toSession: string, toIndex: number) =>
    update((d) => {
      const from = d.sessions.findIndex((x) => x.exercises.some((e) => e.key === itemKey));
      const to = d.sessions.findIndex((x) => x.key === toSession);
      if (from < 0 || to < 0) return d;
      if (from !== to && (d.sessions[to]?.exercises.length ?? 0) >= MAX_EXERCISES) return d;
      const lists = moveBetween(
        d.sessions.map((x) => x.exercises),
        from,
        itemKey,
        to,
        toIndex,
      );
      return { ...d, sessions: d.sessions.map((x, i) => ({ ...x, exercises: lists[i] ?? x.exercises })) };
    });

  const moveSession = (from: number, to: number) =>
    update((d) => {
      const sessions = [...d.sessions];
      const [x] = sessions.splice(from, 1);
      if (!x) return d;
      sessions.splice(to, 0, x);
      return { ...d, sessions };
    });

  const addSession = () =>
    update((d) => ({
      ...d,
      sessions: [
        ...d.sessions,
        { key: nextKey(), name: `Sesión ${String.fromCharCode(65 + d.sessions.length)}`, daysOfWeek: 0, scheduledTime: '', focus: '', notes: '', exercises: [] },
      ],
    }));

  const save = async () => {
    const parsed = routineContentSchema.safeParse(contentOf(draft, kind === 'client'));
    if (!parsed.success) {
      const errs = zodFieldErrors(parsed.error);
      setErrors(errs);
      if (['name', 'goal', 'validFrom', 'validTo', 'notes'].some((k) => errs[k])) setShowData(true);
      setMessage({ tone: 'error', text: 'Revisá los datos marcados en rojo.' });
      return;
    }
    setSaving(true);
    try {
      await onSave(parsed.data);
      setErrors({});
      setDirty(false);
      setMessage({ tone: 'info', text: 'Cambios guardados' });
    } catch (err) {
      setErrors(fieldErrorsOf(err));
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : 'No se pudo guardar.' });
    } finally {
      setSaving(false);
    }
  };
  const close = async () => {
    if (
      dirty &&
      !(await confirmDialog({
        title: '¿Cerrar de todos modos?',
        description: 'Tenés cambios sin guardar.',
        confirmLabel: 'Cerrar sin guardar',
        cancelLabel: 'Seguir editando',
        tone: 'danger',
      }))
    )
      return;
    onClose();
  };

  const findExercise = (key: string) => {
    for (const [si, x] of draft.sessions.entries()) {
      const e = x.exercises.find((y) => y.key === key);
      if (e) return { e, si };
    }
    return null;
  };
  const describe = (a: ActiveDrag) => {
    if (a.kind === 'library') return (a.payload as Exercise).name;
    if (a.kind === 'column') return draft.sessions.find((x) => x.key === a.id)?.name || 'la sesión';
    return findExercise(a.id)?.e.exerciseName ?? 'el ejercicio';
  };
  const overlay = (a: ActiveDrag) => {
    if (a.kind === 'library') return <LibraryCard exercise={a.payload as Exercise} className="w-72 shadow-xl" />;
    if (a.kind === 'column') {
      const x = draft.sessions.find((y) => y.key === a.id);
      return (
        <div className="w-80 rounded-2xl border bg-card p-3 shadow-xl">
          <p className="font-semibold">{x?.name}</p>
          <p className="text-xs text-muted-foreground">{x?.exercises.length ?? 0} ejercicios</p>
        </div>
      );
    }
    const found = findExercise(a.id);
    if (!found) return null;
    return (
      <div className={cn('w-76 rounded-xl border border-l-4 bg-card p-3 shadow-xl', toneOf(found.si).edge)}>
        <p className="text-sm font-medium">{found.e.exerciseName}</p>
        <p className="text-xs text-muted-foreground">{summaryOf(found.e)}</p>
      </div>
    );
  };

  const total = draft.sessions.reduce((n, x) => n + x.exercises.length, 0);

  return (
    <div className="space-y-4">
      <EditorToolbar
        title={draft.name || (kind === 'template' ? 'Plantilla de rutina' : 'Borrador de rutina')}
        subtitle={`${kind === 'template' ? 'Plantilla' : 'Borrador'} · ${draft.sessions.length} ${draft.sessions.length === 1 ? 'sesión' : 'sesiones'} · ${total} ${total === 1 ? 'ejercicio' : 'ejercicios'}`}
        dirty={dirty}
        saving={saving}
        message={message}
        onSave={save}
        onClose={close}
      />
      {errors.sessions && <Alert>{errors.sessions}</Alert>}

      <Card className="overflow-hidden">
        <button
          type="button"
          aria-expanded={showData}
          onClick={() => setShowData((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-muted/40"
        >
          <span>
            <span className="block font-semibold">Datos de la rutina</span>
            <span className="block text-sm text-muted-foreground">
              {[draft.goal || 'Sin objetivo', kind === 'client' && draft.validFrom ? `desde ${draft.validFrom}` : null].filter(Boolean).join(' · ')}
            </span>
          </span>
          <ChevronDown className={cn('size-5 text-muted-foreground transition-transform duration-200', showData && 'rotate-180')} aria-hidden />
        </button>
        <div className={cn('grid transition-[grid-template-rows] duration-300 ease-out', showData ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
          <div className="overflow-hidden">
            <CardContent className="grid gap-4 border-t pt-5 sm:grid-cols-2">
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
          </div>
        </div>
      </Card>

      <ExerciseFieldsPanel />

      <Board
        columns={draft.sessions.map((x) => x.key)}
        boxes={draft.sessions.map((x) => ({ id: x.key, items: x.exercises.map((e) => e.key) }))}
        onMoveItem={moveItem}
        onMoveColumn={moveSession}
        onDropLibrary={(payload, box, index) => insert(payload as Exercise, box, index)}
        renderOverlay={overlay}
        describe={describe}
      >
        <div className="grid items-start gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
          <ExerciseLibrary
            sessions={draft.sessions}
            target={targetKey}
            onTarget={setTarget}
            onAdd={(ex) => targetKey && insert(ex, targetKey)}
          />
          <div className="board-scroll flex items-start gap-3 overflow-x-auto pb-4">
            {draft.sessions.map((x, si) => (
              <SessionColumn
                key={x.key}
                session={x}
                index={si}
                fields={fields}
                errors={errors}
                onChange={(fn) => setSession(x.key, fn)}
                onRemove={async () => {
                  if (
                    x.exercises.length === 0 ||
                    (await confirmDialog({
                      title: `¿Quitar la sesión «${x.name || 'sin nombre'}» y sus ${x.exercises.length} ejercicios?`,
                      confirmLabel: 'Quitar sesión',
                      tone: 'danger',
                    }))
                  ) {
                    update((d) => ({ ...d, sessions: d.sessions.filter((y) => y.key !== x.key) }));
                  }
                }}
              />
            ))}
            {draft.sessions.length < MAX_SESSIONS && (
              <button
                type="button"
                onClick={addSession}
                className="flex h-40 w-64 shrink-0 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed text-sm font-medium text-muted-foreground transition-colors hover:border-primary/50 hover:bg-secondary/40 hover:text-primary"
              >
                <Plus className="size-5" aria-hidden />
                Agregar sesión
              </button>
            )}
          </div>
        </div>
      </Board>
      <p className="text-xs text-muted-foreground">
        Arrastrá los ejercicios desde la biblioteca, o tocá + para agregarlos a la sesión elegida. Con el teclado: tabulá hasta la agarradera, espacio
        para tomar, flechas para mover y espacio para soltar. Una sesión sin días es libre: el cliente la registra cuando la hace.
      </p>
    </div>
  );
}

/** Resumen de la tarjeta con todo lo que tiene valor, también lo de campos ocultos. */
function summaryOf(e: ExerciseDraft): string {
  const num = (v: string) => (v.trim() === '' || Number.isNaN(Number(v)) ? null : Number(v));
  return (
    prescription({
      sets: num(e.sets),
      reps: e.reps.trim() || null,
      load: e.load.trim() || null,
      restSeconds: num(e.restSeconds),
      tempo: e.tempo.trim() || null,
      effort: e.effort.trim() || null,
      duration: e.duration.trim() || null,
      distance: e.distance.trim() || null,
    }) || 'Sin indicaciones todavía'
  );
}

// -----------------------------------------------------------------------------
// Columna de una sesión
// -----------------------------------------------------------------------------

function SessionColumn({
  session: x,
  index: si,
  fields,
  errors,
  onChange,
  onRemove,
}: {
  session: SessionDraft;
  index: number;
  fields: readonly RoutineExerciseField[];
  errors: Record<string, string>;
  onChange: (fn: (x: SessionDraft) => SessionDraft) => void;
  onRemove: () => void;
}) {
  const base = `sessions.${si}`;
  const settingsError = ['name', 'daysOfWeek', 'scheduledTime', 'focus', 'notes'].some((k) => errors[`${base}.${k}`]);
  const [open, setOpen] = useState(false);
  const showSettings = open || settingsError;
  const tone = toneOf(si);
  const setEx = (key: string, patch: Partial<ExerciseDraft>) => onChange((y) => ({ ...y, exercises: y.exercises.map((e) => (e.key === key ? { ...e, ...patch } : e)) }));
  const meta = [daysLabel(x.daysOfWeek, 'Libre'), x.scheduledTime, x.focus].filter(Boolean).join(' · ');

  return (
    <BoardColumn id={x.key} name={x.name || `Sesión ${si + 1}`}>
      {(handle) => (
        <>
          <header className="space-y-1 px-3 pt-3">
            <div className="flex items-center gap-1.5">
              <DragHandle {...handle} label={`Mover la sesión ${x.name}`} />
              <span className={cn('size-2.5 shrink-0 rounded-full', tone.dot)} aria-hidden />
              <input
                aria-label="Nombre de la sesión"
                value={x.name}
                aria-invalid={!!errors[`${base}.name`]}
                onChange={(e) => onChange((y) => ({ ...y, name: e.target.value }))}
                className="min-w-0 flex-1 rounded-md bg-transparent px-1 py-0.5 font-semibold focus:bg-card focus:outline-none focus:ring-2 focus:ring-ring aria-invalid:ring-2 aria-invalid:ring-destructive"
              />
              <span className="rounded-full bg-card px-2 py-0.5 text-xs font-semibold text-muted-foreground tabular-nums">{x.exercises.length}</span>
              <button
                type="button"
                aria-label="Ajustes de la sesión"
                aria-expanded={showSettings}
                onClick={() => setOpen((v) => !v)}
                className={cn('flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-card hover:text-foreground', showSettings && 'bg-card text-foreground')}
              >
                <Settings2 className="size-4" aria-hidden />
              </button>
            </div>
            <p className="truncate pl-9 text-xs text-muted-foreground">{meta}</p>
          </header>

          <div className={cn('grid transition-[grid-template-rows] duration-300 ease-out', showSettings ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
            <div className="overflow-hidden">
              <div className="mx-2 mt-2 space-y-3 rounded-xl border bg-card p-3">
                <FormField id={`${base}.daysOfWeek`} label="Días" error={errors[`${base}.daysOfWeek`]}>
                  <DaysPicker compact id={`${base}.daysOfWeek`} value={x.daysOfWeek} onChange={(v) => onChange((y) => ({ ...y, daysOfWeek: v }))} />
                </FormField>
                <div className="grid grid-cols-2 gap-2">
                  <FormField id={`${base}.scheduledTime`} label="Hora" error={errors[`${base}.scheduledTime`]}>
                    <Input className="h-9" id={`${base}.scheduledTime`} type="time" value={x.scheduledTime} onChange={(e) => onChange((y) => ({ ...y, scheduledTime: e.target.value }))} />
                  </FormField>
                  <FormField id={`${base}.focus`} label="Enfoque" error={errors[`${base}.focus`]}>
                    <Input className="h-9" id={`${base}.focus`} placeholder="Piernas…" value={x.focus} onChange={(e) => onChange((y) => ({ ...y, focus: e.target.value }))} />
                  </FormField>
                </div>
                <FormField id={`${base}.notes`} label="Indicaciones" error={errors[`${base}.notes`]}>
                  <Textarea id={`${base}.notes`} rows={2} value={x.notes} onChange={(e) => onChange((y) => ({ ...y, notes: e.target.value }))} />
                </FormField>
                <Button variant="ghost" size="sm" className="w-full text-destructive hover:bg-destructive/10" onClick={onRemove}>
                  <Trash2 className="size-4" aria-hidden /> Quitar sesión
                </Button>
              </div>
            </div>
          </div>

          {errors[`${base}.exercises`] && <p className="px-3 pt-2 text-sm text-destructive">{errors[`${base}.exercises`]}</p>}
          <BoardBox
            id={x.key}
            items={x.exercises.map((e) => e.key)}
            empty={
              <>
                <Dumbbell className="size-5" aria-hidden />
                Arrastrá ejercicios aquí
              </>
            }
          >
            {x.exercises.map((e, ei) => (
              <BoardCard key={e.key} id={e.key}>
                {(h) => (
                  <ExerciseCard
                    exercise={e}
                    fields={fields}
                    prefix={`${base}.exercises.${ei}`}
                    edge={tone.edge}
                    handle={h}
                    errors={errors}
                    onChange={(patch) => setEx(e.key, patch)}
                    onRemove={() => onChange((y) => ({ ...y, exercises: y.exercises.filter((z) => z.key !== e.key) }))}
                  />
                )}
              </BoardCard>
            ))}
          </BoardBox>
        </>
      )}
    </BoardColumn>
  );
}

// -----------------------------------------------------------------------------
// Tarjeta de un ejercicio
// -----------------------------------------------------------------------------

function MiniField({
  id,
  label,
  value,
  error,
  placeholder,
  numeric,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  error?: string;
  placeholder?: string;
  numeric?: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <div className="min-w-0 space-y-0.5">
      <label htmlFor={id} className="block text-[11px] font-medium text-muted-foreground">
        {label}
      </label>
      <Input
        id={id}
        className="h-8 px-2 text-sm"
        inputMode={numeric ? 'numeric' : undefined}
        placeholder={placeholder}
        value={value}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {error && (
        <p id={`${id}-error`} className="text-[11px] leading-tight text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** Cómo se escribe cada campo en la tarjeta. */
const FIELD_INPUT: Record<RoutineExerciseField, { placeholder?: string; numeric?: boolean }> = {
  sets: { numeric: true },
  reps: { placeholder: '10-12' },
  restSeconds: { numeric: true },
  blockLabel: { placeholder: 'A1' },
  load: { placeholder: '20 kg' },
  tempo: { placeholder: '3-1-1' },
  effort: { placeholder: 'RPE 8' },
  duration: { placeholder: '20 min' },
  distance: { placeholder: '5 km' },
  notes: {},
};
const FIELD_SHORT = Object.fromEntries(ROUTINE_EXERCISE_FIELDS.map((f) => [f.key, f.short])) as Record<RoutineExerciseField, string>;

/** Campos que salen siempre arriba de la tarjeta; el resto va en «Más detalles». */
const TOP_FIELDS = 3;

function ExerciseCard({
  exercise: e,
  fields,
  prefix,
  edge,
  handle,
  errors,
  onChange,
  onRemove,
}: {
  exercise: ExerciseDraft;
  fields: readonly RoutineExerciseField[];
  prefix: string;
  edge: string;
  handle: HandleProps;
  errors: Record<string, string>;
  onChange: (patch: Partial<ExerciseDraft>) => void;
  onRemove: () => void;
}) {
  const err = (k: RoutineExerciseField | 'exerciseId') => errors[`${prefix}.${k}`];
  const [open, setOpen] = useState(false);

  // Lo que la persona usa, en el orden de la tarjeta. Un campo oculto que ya
  // tiene datos (o un error) sigue a mano, marcado «oculto», para no perderlo.
  const shown = ROUTINE_EXERCISE_FIELDS.map((f) => f.key).filter((k) => fields.includes(k));
  const top = shown.filter((k) => k !== 'notes').slice(0, TOP_FIELDS);
  const rest = shown.filter((k) => k !== 'notes' && !top.includes(k));
  const hiddenWithData = ROUTINE_EXERCISE_FIELDS.map((f) => f.key).filter((k) => !fields.includes(k) && (e[k].trim() !== '' || !!err(k)));
  const notesShown = shown.includes('notes');
  const hasMore = rest.length > 0 || notesShown || hiddenWithData.length > 0;
  const moreError = [...rest, ...hiddenWithData, ...(notesShown ? (['notes'] as const) : [])].some((k) => !!err(k));
  const more = hasMore && (open || moreError);
  const anyError = moreError || top.some((k) => !!err(k)) || !!err('exerciseId');

  const f = (k: RoutineExerciseField) => (
    <MiniField
      key={k}
      id={`${prefix}.${k}`}
      label={FIELD_SHORT[k]}
      value={e[k]}
      error={err(k)}
      placeholder={FIELD_INPUT[k].placeholder}
      numeric={FIELD_INPUT[k].numeric}
      onChange={(v) => onChange({ [k]: v })}
    />
  );
  const hiddenGrid = hiddenWithData.filter((k) => k !== 'notes');
  return (
    <article
      className={cn(
        'rounded-xl border border-l-4 bg-card p-2.5 shadow-[0_1px_2px_rgb(47_58_74/0.05)] transition-shadow hover:shadow-md',
        edge,
        anyError && 'border-destructive',
      )}
    >
      <div className="flex items-start gap-1">
        <DragHandle {...handle} label={`Mover ${e.exerciseName}`} />
        <div className="min-w-0 flex-1 pt-0.5">
          <p className="text-sm leading-tight font-medium">
            {e.blockLabel && <span className="mr-1.5 rounded bg-secondary px-1.5 py-0.5 text-[11px] font-semibold text-secondary-foreground">{e.blockLabel}</span>}
            {e.exerciseName}
          </p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{summaryOf(e)}</p>
        </div>
        {hasMore && (
          <button
            type="button"
            aria-label={more ? 'Menos detalles' : 'Más detalles'}
            aria-expanded={more}
            onClick={() => setOpen((v) => !v)}
            className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ChevronDown className={cn('size-4 transition-transform duration-200', more && 'rotate-180')} aria-hidden />
          </button>
        )}
        <button
          type="button"
          aria-label={`Quitar ${e.exerciseName}`}
          onClick={onRemove}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 className="size-4" aria-hidden />
        </button>
      </div>
      {top.length > 0 && <div className="mt-2 grid grid-cols-3 gap-1.5">{top.map((k) => f(k))}</div>}
      {hasMore && (
        <div className={cn('grid transition-[grid-template-rows] duration-300 ease-out', more ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
          <div className="overflow-hidden">
            {rest.length > 0 && <div className="mt-1.5 grid grid-cols-3 gap-1.5">{rest.map((k) => f(k))}</div>}
            {notesShown && <div className="mt-1.5">{f('notes')}</div>}
            {hiddenWithData.length > 0 && (
              <div role="group" aria-label="Campos ocultos con datos" className="mt-2.5 rounded-lg border border-dashed p-2">
                <p className="mb-1 text-[11px] leading-tight text-muted-foreground">Ocultos, con datos que se conservan</p>
                {hiddenGrid.length > 0 && <div className="grid grid-cols-3 gap-1.5">{hiddenGrid.map((k) => f(k))}</div>}
                {hiddenWithData.includes('notes') && <div className={cn(hiddenGrid.length > 0 && 'mt-1.5')}>{f('notes')}</div>}
              </div>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

// -----------------------------------------------------------------------------
// Campos de los ejercicios (D162)
// -----------------------------------------------------------------------------

/**
 * Casillas para elegir qué campos lleva cada tarjeta de ejercicio. Se guarda
 * para la persona al tocar cada una y vale para todas sus rutinas y plantillas.
 */
function ExerciseFieldsPanel() {
  const settings = useRoutineEditorSettings();
  const save = useSaveRoutineEditorSettings();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const fields = settings.data?.exerciseFields ?? DEFAULT_ROUTINE_EXERCISE_FIELDS;
  const ready = !!settings.data;

  const change = (next: RoutineExerciseField[]) => {
    setSaved(false);
    save.mutate(next, { onSuccess: () => setSaved(true) });
  };
  const toggle = (k: RoutineExerciseField) => change(fields.includes(k) ? fields.filter((x) => x !== k) : [...fields, k]);
  const names = ROUTINE_EXERCISE_FIELDS.filter((f) => fields.includes(f.key)).map((f) => f.short.replace(' (s)', ''));
  const hidden = ROUTINE_EXERCISE_FIELDS.length - names.length;

  return (
    <Card className="overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="exercise-fields"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-muted/40"
      >
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
            <ListChecks className="size-5" aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block font-semibold">Campos de los ejercicios</span>
            <span className="block truncate text-sm text-muted-foreground">
              {names.length ? names.join(' · ') : 'Ninguno: solo el nombre del ejercicio'}
              {hidden > 0 && names.length > 0 ? ` · ${hidden} ${hidden === 1 ? 'oculto' : 'ocultos'}` : ''}
            </span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="hidden text-sm font-medium text-primary sm:inline">{open ? 'Listo' : 'Configurar'}</span>
          <ChevronDown className={cn('size-5 text-muted-foreground transition-transform duration-200', open && 'rotate-180')} aria-hidden />
        </span>
      </button>
      <div id="exercise-fields" className={cn('grid transition-[grid-template-rows] duration-300 ease-out', open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
        <div className="overflow-hidden">
          <CardContent className="space-y-4 border-t pt-5">
            <fieldset disabled={!ready} className="space-y-3">
              <legend className="text-sm text-muted-foreground">
                Marcá lo que usás al armar una rutina. Se guarda para vos y vale para todas tus rutinas y plantillas.
              </legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
                {ROUTINE_EXERCISE_FIELDS.map((f) => {
                  const on = fields.includes(f.key);
                  return (
                    <label
                      key={f.key}
                      className={cn(
                        'relative flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition-[background-color,border-color,box-shadow] duration-200 select-none',
                        'has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-primary/20',
                        on ? 'border-primary bg-ink' : 'border-input bg-card hover:border-primary/50 hover:bg-secondary/40',
                      )}
                    >
                      <input type="checkbox" className="peer sr-only" checked={on} onChange={() => toggle(f.key)} />
                      <span
                        aria-hidden
                        className={cn(
                          'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border-2 transition-colors',
                          on ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card',
                        )}
                      >
                        {on && <Check className="animate-check size-3.5" strokeWidth={3} />}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm leading-tight font-medium">{f.label}</span>
                        <span className="block text-xs text-muted-foreground">Ej.: {f.example}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                Ocultar un campo no borra lo que ya tiene un ejercicio: queda en la tarjeta, aparte, y el cliente lo sigue viendo. El cliente solo ve
                los campos que tienen algo escrito.
              </p>
              <div className="flex items-center gap-3">
                <span role="status" className="text-xs text-muted-foreground">
                  {save.isPending ? 'Guardando…' : saved ? 'Guardado' : ''}
                </span>
                {settings.data && !settings.data.isDefault && (
                  <Button variant="ghost" size="sm" onClick={() => change([...DEFAULT_ROUTINE_EXERCISE_FIELDS])}>
                    Volver a los de siempre
                  </Button>
                )}
              </div>
            </div>
            {save.isError && <Alert>{save.error instanceof Error ? save.error.message : 'No se pudo guardar.'}</Alert>}
          </CardContent>
        </div>
      </div>
    </Card>
  );
}

// -----------------------------------------------------------------------------
// Biblioteca
// -----------------------------------------------------------------------------

function LibraryCard({ exercise: ex, className }: { exercise: Exercise; className?: string }) {
  const image = ex.media.find((m) => m.kind === 'image');
  return (
    <div className={cn('flex items-center gap-2.5 rounded-xl border bg-card p-2', className)}>
      {image ? (
        <img src={image.url} alt="" loading="lazy" className="size-10 shrink-0 rounded-lg border object-cover" />
      ) : (
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
          <Dumbbell className="size-4" aria-hidden />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{ex.name}</span>
        <span className="block truncate text-xs text-muted-foreground">{[ex.primaryMuscleGroup?.name, ex.equipment].filter(Boolean).join(' · ') || 'Ejercicio'}</span>
      </span>
    </div>
  );
}

function ExerciseLibrary({
  sessions,
  target,
  onTarget,
  onAdd,
}: {
  sessions: SessionDraft[];
  target: string | null;
  onTarget: (key: string) => void;
  onAdd: (e: Exercise) => void;
}) {
  const [q, setQ] = useState('');
  const [muscle, setMuscle] = useState('');
  const term = useDebounced(q.trim());
  const muscles = useMuscleGroups();
  const results = useExerciseSearch({ q: term, muscle, limit: 30 });
  const items = useMemo(() => results.data?.pages.flatMap((p) => p.items) ?? [], [results.data]);
  const targetName = sessions.find((x) => x.key === target)?.name;
  const full = (sessions.find((x) => x.key === target)?.exercises.length ?? 0) >= MAX_EXERCISES;

  return (
    <aside aria-label="Biblioteca de ejercicios" className="flex max-h-[22rem] flex-col rounded-2xl border bg-card lg:sticky lg:top-28 lg:max-h-[calc(100vh-9rem)]">
      <div className="space-y-2 border-b p-3">
        <div>
          <p className="font-semibold">Ejercicios</p>
          <p className="text-xs text-muted-foreground">Arrastralos a una sesión.</p>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Buscar ejercicio" placeholder="Buscar ejercicio…" className="h-9 pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select aria-label="Músculo" className="h-9" value={muscle} onChange={(e) => setMuscle(e.target.value)}>
          <option value="">Todos los músculos</option>
          {(muscles.data ?? []).map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </Select>
        {sessions.length > 1 && (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="shrink-0">El + agrega a</span>
            <Select aria-label="Sesión donde agrega el botón +" className="h-8 text-xs" value={target ?? ''} onChange={(e) => onTarget(e.target.value)}>
              {sessions.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.name || 'Sin nombre'}
                </option>
              ))}
            </Select>
          </label>
        )}
      </div>
      <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2" aria-busy={results.isFetching}>
        {results.isPending &&
          Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="skeleton h-14 rounded-xl" aria-hidden />
          ))}
        {results.data && items.length === 0 && <li className="px-2 py-6 text-center text-sm text-muted-foreground">No hay ejercicios con ese nombre.</li>}
        {items.map((ex) => (
          <li key={ex.id} className="group relative">
            <LibraryItem id={ex.id} payload={ex} name={ex.name} className="border-transparent">
              <LibraryCard exercise={ex} className="border-0 bg-transparent pr-10" />
            </LibraryItem>
            <button
              type="button"
              disabled={!target || full}
              aria-label={`Agregar ${ex.name}${targetName ? ` a ${targetName}` : ''}`}
              title={targetName ? `Agregar a ${targetName}` : 'Primero agregá una sesión'}
              onClick={() => onAdd(ex)}
              className="absolute top-1/2 right-2 flex size-7 -translate-y-1/2 items-center justify-center rounded-full bg-secondary text-primary opacity-70 transition-[opacity,transform,background-color] group-hover:opacity-100 hover:scale-110 hover:bg-primary hover:text-primary-foreground focus-visible:opacity-100 disabled:opacity-30"
            >
              <Plus className="size-4" aria-hidden />
            </button>
          </li>
        ))}
        {results.hasNextPage && (
          <li>
            <Button variant="ghost" size="sm" className="w-full" disabled={results.isFetchingNextPage} onClick={() => results.fetchNextPage()}>
              {results.isFetchingNextPage ? 'Cargando…' : 'Ver más'}
            </Button>
          </li>
        )}
      </ul>
    </aside>
  );
}
