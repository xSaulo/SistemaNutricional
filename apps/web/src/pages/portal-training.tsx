import {
  addDaysIso,
  type RoutineSession,
  WORKOUT_WEEK_MAX_DAYS,
  type WorkoutWeekLog,
  WORKOUT_STATUS_LABELS,
  type WorkoutDay,
  type WorkoutDaySession,
  type WorkoutLog,
  type WorkoutLogInput,
  workoutLogInputSchema,
  type WorkoutStatus,
} from '@sn/shared';
import { CalendarDays, ChevronDown, CircleCheck, CircleDashed, CircleX, Dumbbell, NotebookPen, PlayCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { CheckButton, mondayOf, PdfButton } from '@/features/checklist/diet-day';
import { celebrate } from '@/components/form/celebrate';
import { ExerciseMediaGallery } from '@/features/training/exercise-media';
import { usePortalTraining, usePortalTrainingWeek, usePortalWorkoutHistory, useWorkoutActions, type WorkoutAction } from '@/features/training/queries';
import { prescription, sessionDays } from '@/features/training/routine-view';
import { completedThisWeek, ExerciseStats, sessionGroup, TrainingHero, TrainingIcon, type WeekRoutine } from '@/features/training/week-view';
import { cn } from '@/lib/cn';
import { WorkoutLogCard } from '@/features/training/routines-section';
import { formatDate } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { Loading } from '@/components/loading';
import { confirmDialog } from '@/components/confirm-dialog';

/** Entrenamiento en el portal: la rutina del día y el registro de lo hecho. */
export function PortalTrainingPage() {
  const day = usePortalTraining('');
  const actions = useWorkoutActions('');
  const [showHistory, setShowHistory] = useState(false);
  const today = day.data?.today ?? '';
  const from = today ? addDaysIso(today, -(WORKOUT_WEEK_MAX_DAYS - 1)) : '';
  const recent = usePortalTrainingWeek(from, today);
  const logs = recent.data?.from === from ? recent.data.logs : [];
  const routine: WeekRoutine | null = day.data?.routine ? { ...day.data.routine, sessions: day.data.sessions.map((x) => x.session) } : null;
  const doneToday = day.data?.sessions.filter((s) => s.log?.status === 'completed').length ?? 0;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">Entrenamiento</h1>
          <p className="text-sm text-muted-foreground">Elegí la sesión que vas a hacer y marcá cada ejercicio.</p>
        </div>
        {day.data?.routine && <PdfButton to="/portal-imprimir/entrenamiento" label="Bajar mi rutina en PDF" />}
      </div>
      {day.error && !day.data && <Alert>No pudimos cargar tu entrenamiento. Probá de nuevo en un momento.</Alert>}
      {day.isPending && <Loading />}
      {day.data && !routine && <NoRoutine nextFrom={day.data.nextRoutineFrom} />}
      {day.data && routine && (
        <>
          <TrainingHero routine={routine} doneWeek={completedThisWeek(logs, mondayOf(today))} doneToday={doneToday} />
          {day.data.routine?.notes && <p className="whitespace-pre-line rounded-2xl bg-muted/60 px-4 py-3 text-sm">{day.data.routine.notes}</p>}
          {actions.error && <Alert>{actions.error.message}</Alert>}
          <section aria-label="Tus sesiones" className="space-y-3">
            <h2 className="px-1 text-sm font-bold uppercase tracking-wide text-muted-foreground">Tus sesiones</h2>
            <div className="stagger space-y-3">
              {day.data.sessions.map((s) => (
                <SessionCard
                  key={s.session.id}
                  item={s}
                  day={day.data!}
                  logs={logs}
                  actions={actions}
                  // Abierta la que lleva algo hoy; si ninguna, la sugerida para hoy o, si es una sola, esa.
                  defaultOpen={!!s.log || (!day.data!.sessions.some((x) => x.log) && (s.planned || day.data!.sessions.length === 1))}
                />
              ))}
            </div>
          </section>
          <RecentTraining logs={logs} today={today} />
        </>
      )}
      <div className="pt-2">
        <Button variant="outline" className="w-full" onClick={() => setShowHistory((v) => !v)}>
          {showHistory ? 'Ocultar todo lo que he registrado' : 'Ver todo lo que he registrado'}
        </Button>
      </div>
      {showHistory && <PortalHistory />}
    </div>
  );
}

function NoRoutine({ nextFrom }: { nextFrom: string | null }) {
  return (
    <section className="flex animate-enter items-center gap-4 rounded-3xl border bg-gradient-to-br from-secondary to-card p-5 shadow-sm">
      <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-card text-primary shadow-sm">
        <Dumbbell aria-hidden className="size-7" />
      </span>
      <div className="text-sm">
        <p className="font-semibold">Todavía no tenés una rutina.</p>
        <p className="text-muted-foreground">
          {nextFrom ? `Tu próxima rutina empieza el ${formatDate(nextFrom)}.` : 'Tu entrenador te la va a asignar pronto.'}
        </p>
      </div>
    </section>
  );
}

const shortDate = (date: string) =>
  new Intl.DateTimeFormat('es-CR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
    .format(new Date(`${date}T12:00:00`))
    .replace(/\./g, '');

function dayLabel(date: string, today: string): string {
  if (date === today) return 'Hoy';
  if (date === addDaysIso(today, -1)) return 'Ayer';
  const t = shortDate(date);
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const STATUS_LOOK: Record<WorkoutStatus, { icon: typeof CircleCheck; chip: string }> = {
  completed: { icon: CircleCheck, chip: 'bg-primary text-primary-foreground' },
  partial: {
    icon: CircleDashed,
    chip: 'bg-warning-soft text-warning-soft-foreground',
  },
  skipped: { icon: CircleX, chip: 'bg-muted text-muted-foreground' },
};

const STATUS_RANK: Record<WorkoutStatus, number> = {
  completed: 2,
  partial: 1,
  skipped: 0,
};

/** Una sesión por nombre y día (con su mejor estado), aunque venga de versiones distintas de la rutina. */
function uniqueByName(logs: readonly WorkoutWeekLog[]): WorkoutWeekLog[] {
  const best = new Map<string, WorkoutWeekLog>();
  for (const l of logs) {
    const prev = best.get(l.sessionName);
    if (!prev || STATUS_RANK[l.status] > STATUS_RANK[prev.status]) best.set(l.sessionName, l);
  }
  return [...best.values()];
}

/** Lo que entrenó en las últimas dos semanas: cada día con sus sesiones. */
function RecentTraining({ logs, today }: { logs: readonly WorkoutWeekLog[]; today: string }) {
  const days = [...new Set(logs.map((l) => l.date))].sort().reverse();
  return (
    <section aria-label="Lo que entrenaste" className="space-y-2">
      <h2 className="px-1 text-sm font-bold uppercase tracking-wide text-muted-foreground">Lo que entrenaste</h2>
      {days.length === 0 ? (
        <p className="rounded-2xl bg-muted/60 px-4 py-3 text-sm text-muted-foreground">Todavía no registraste entrenamientos en estas dos semanas.</p>
      ) : (
        <ol className="stagger divide-y overflow-hidden rounded-2xl border bg-card shadow-sm">
          {days.map((d) => (
            <li key={d} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3">
              <span className={cn('w-24 shrink-0 text-sm font-semibold', d === today && 'text-primary')}>{dayLabel(d, today)}</span>
              <span className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                {uniqueByName(logs.filter((l) => l.date === d)).map((l) => {
                  const look = STATUS_LOOK[l.status];
                  return (
                    <span key={l.sessionId} className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold', look.chip)}>
                      <look.icon aria-hidden className="size-3.5" strokeWidth={2.5} />
                      {l.sessionName}
                      <span className="sr-only">: {WORKOUT_STATUS_LABELS[l.status]}</span>
                    </span>
                  );
                })}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Ejercicios marcados según el registro: una sesión completa sin detalle cuenta todos. */
function checkedFromLog(session: RoutineSession, log: WorkoutLog | null): Set<string> {
  if (!log || log.status === 'skipped') return new Set();
  if (log.exercises.length === 0) return log.status === 'completed' ? new Set(session.exercises.map((e) => e.id)) : new Set();
  return new Set(log.exercises.filter((e) => e.completed).map((e) => e.routineExerciseId));
}

const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x));

function SessionCard({
  item,
  day,
  logs,
  actions,
  defaultOpen,
}: {
  item: WorkoutDaySession;
  day: WorkoutDay;
  logs: readonly WorkoutWeekLog[];
  actions: ReturnType<typeof useWorkoutActions>;
  defaultOpen: boolean;
}) {
  const { session, log } = item;
  const [open, setOpen] = useState(defaultOpen);
  const [form, setForm] = useState(false);
  const [howTo, setHowTo] = useState<string | null>(null);
  const [checked, setChecked] = useState(() => checkedFromLog(session, log));
  // Lo que falta mandar: los checks se mandan de a uno y el último que se marcó es el que queda.
  const queued = useRef<Set<string> | null>(null);
  const sending = useRef(false);
  const group = sessionGroup(session);
  const total = session.exercises.length;
  const done = session.exercises.filter((e) => checked.has(e.id)).length;
  const complete = total > 0 && done === total;
  const last = logs.filter((l) => (l.sessionId === session.id || l.sessionName === session.name) && l.status !== 'skipped' && l.date < day.today).at(-1);

  useEffect(() => {
    if (!sending.current) setChecked(checkedFromLog(session, log));
  }, [session, log]);

  const send = async (next: Set<string>) => {
    if (sending.current) {
      queued.current = next;
      return;
    }
    sending.current = true;
    try {
      let target: Set<string> | null = next;
      while (target) {
        queued.current = null;
        const body: WorkoutAction =
          target.size === 0
            ? {
                kind: 'remove',
                body: { date: day.date, sessionId: session.id },
              }
            : {
                kind: 'log',
                body: workoutLogInputSchema.parse({
                  date: day.date,
                  sessionId: session.id,
                  status: session.exercises.every((e) => target!.has(e.id)) ? 'completed' : 'partial',
                  perceivedEffort: log?.perceivedEffort ?? null,
                  rating: log?.rating ?? null,
                  durationMin: log?.durationMin ?? null,
                  comment: log?.comment ?? null,
                  exercises: session.exercises.map((e) => {
                    const prev = log?.exercises.find((x) => x.routineExerciseId === e.id);
                    return {
                      routineExerciseId: e.id,
                      completed: target!.has(e.id),
                      sets: prev?.sets ?? [],
                      note: prev?.note ?? null,
                    };
                  }),
                }),
              };
        if (body.kind === 'remove' && !log) break;
        await actions.mutateAsync(body).catch(() => undefined);
        target = queued.current;
      }
    } finally {
      sending.current = false;
    }
  };

  const toggle = (id: string) => {
    const next = new Set(checked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    const nowComplete = total > 0 && session.exercises.every((e) => next.has(e.id));
    if (nowComplete && !complete)
      celebrate({
        title: '¡Sesión completada!',
        description: `${session.name} quedó hecha hoy.`,
        big: true,
      });
    setChecked(next);
    void send(next);
  };

  const markAll = () => {
    const next = complete ? new Set<string>() : new Set(session.exercises.map((e) => e.id));
    if (!complete)
      celebrate({
        title: '¡Sesión completada!',
        description: `${session.name} quedó hecha hoy.`,
        big: true,
      });
    setChecked(next);
    void send(next);
  };

  return (
    <article className={cn('overflow-hidden rounded-3xl border bg-card shadow-sm transition-colors', complete && 'border-primary/50 ring-1 ring-primary/20')}>
      <div className={cn('flex items-center gap-3 p-4', complete ? 'bg-gradient-to-r from-secondary to-card' : 'bg-gradient-to-r from-muted/60 to-card')}>
        <TrainingIcon text={`${group} ${session.name}`} className="size-12" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-bold">{session.name}</h3>
          <p className="truncate text-xs text-muted-foreground">{group !== session.name ? group : `${total} ${total === 1 ? 'ejercicio' : 'ejercicios'}`}</p>
          <p className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] text-muted-foreground">
            {session.daysOfWeek !== 0 && (
              <span className="inline-flex items-center gap-1">
                <CalendarDays aria-hidden className="size-3" />
                Sugerida: {sessionDays(session.daysOfWeek).toLowerCase()}
                {session.scheduledTime && ` · ${session.scheduledTime}`}
              </span>
            )}
            {last && <span>Última vez: {shortDate(last.date)}</span>}
          </p>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="-mx-2 inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-primary hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {open ? 'Ocultar ejercicios' : `Ver ${total} ${total === 1 ? 'ejercicio' : 'ejercicios'}`}
            <ChevronDown aria-hidden className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
          </button>
        </div>
        {day.editable && total > 0 && (
          <CheckButton size="lg" checked={complete} label={complete ? `Desmarcar ${session.name}` : `Marcar ${session.name} completa`} onClick={markAll} />
        )}
      </div>
      {total > 0 && (
        <div className="px-4">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className={cn(complete ? 'text-primary' : 'text-muted-foreground')}>
              {complete ? 'Completada hoy' : done > 0 ? 'En curso' : 'Sin empezar hoy'}
            </span>
            <span className="tabular-nums text-muted-foreground">
              {done} de {total}
            </span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
            <div
              className="progress-motion h-full rounded-full bg-primary transition-[width] duration-500 ease-out"
              style={{ width: `${total ? (done / total) * 100 : 0}%` }}
            />
          </div>
        </div>
      )}
      {open && (
        <div className="animate-enter space-y-3 p-4 pt-2">
          {form ? (
            <WorkoutForm
              session={session}
              date={day.date}
              log={log}
              busy={actions.isPending}
              onCancel={() => setForm(false)}
              onSave={(body) => {
                actions.mutate({ kind: 'log', body });
                setForm(false);
              }}
            />
          ) : (
            <>
              {session.notes && <p className="whitespace-pre-line text-sm">{session.notes}</p>}
              <ol className="divide-y">
                {session.exercises.map((e, i) => {
                  const media = day.media[e.exerciseId] ?? [];
                  const instructions = day.instructions[e.exerciseId];
                  const isDone = checked.has(e.id);
                  return (
                    <li key={e.id} className={cn('flex gap-3 py-3 transition-opacity', isDone && 'opacity-80')}>
                      <div className="relative">
                        <TrainingIcon text={`${e.primaryMuscle ?? ''} ${e.exerciseName}`} className="size-11" />
                        <span className="absolute -left-1.5 -top-1.5 grid min-w-5 place-items-center rounded-full bg-card px-1 text-[10px] font-bold text-muted-foreground shadow ring-1 ring-border">
                          {e.blockLabel ?? i + 1}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1 text-sm">
                        <p className={cn('font-semibold leading-tight', isDone && 'text-muted-foreground line-through decoration-primary/60')}>
                          {e.exerciseName}
                        </p>
                        {e.primaryMuscle && <p className="text-xs text-muted-foreground">{e.primaryMuscle}</p>}
                        <ExerciseStats e={e} />
                        {e.notes && <p className="mt-1 whitespace-pre-line text-xs text-muted-foreground">{e.notes}</p>}
                        {(media.length > 0 || instructions) &&
                          (howTo === e.id ? (
                            <div className="mt-2 animate-enter space-y-2">
                              {instructions && <p className="whitespace-pre-line">{instructions}</p>}
                              <ExerciseMediaGallery media={media} />
                              <button type="button" className="-mx-2 inline-flex min-h-10 items-center rounded-lg px-2 text-xs font-semibold text-primary hover:bg-secondary" onClick={() => setHowTo(null)}>
                                Ocultar
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="-mx-2 mt-0.5 inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-primary hover:bg-secondary"
                              onClick={() => setHowTo(e.id)}
                            >
                              <PlayCircle aria-hidden className="size-3.5" />
                              Cómo se hace
                            </button>
                          ))}
                      </div>
                      {day.editable && (
                        <CheckButton
                          checked={isDone}
                          label={isDone ? `Desmarcar ${e.exerciseName}` : `Marcar ${e.exerciseName}`}
                          onClick={() => toggle(e.id)}
                        />
                      )}
                    </li>
                  );
                })}
              </ol>
              {log && <LoggedSummary log={log} />}
              {day.editable && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" disabled={actions.isPending} onClick={() => setForm(true)}>
                    <NotebookPen aria-hidden className="size-4" />
                    {log ? 'Cambiar series y cargas' : 'Anotar series y cargas'}
                  </Button>
                  {log && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={actions.isPending}
                      onClick={async () => {
                        if (
                          await confirmDialog({
                            title: '¿Borrar lo registrado hoy en esta sesión?',
                            confirmLabel: 'Borrar registro',
                            tone: 'danger',
                          })
                        )
                          actions.mutate({
                            kind: 'remove',
                            body: { date: day.date, sessionId: session.id },
                          });
                      }}
                    >
                      Borrar registro
                    </Button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
      {!open && <div className="h-3" />}
    </article>
  );
}

function LoggedSummary({ log }: { log: WorkoutLog }) {
  const details = [
    log.durationMin != null ? `${log.durationMin} min` : null,
    log.perceivedEffort != null ? `esfuerzo ${log.perceivedEffort}/10` : null,
    log.rating != null ? `te gustó ${log.rating}/5` : null,
  ].filter(Boolean);
  if (details.length === 0 && !log.comment) return null;
  return (
    <div className="rounded-md bg-muted p-3 text-sm">
      {details.length > 0 && <p>{details.join(' · ')}</p>}
      {log.comment && <p className="whitespace-pre-line text-muted-foreground">{log.comment}</p>}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Formulario del registro
// -----------------------------------------------------------------------------

interface SetDraft {
  reps: string;
  loadKg: string;
}
interface ExerciseLogDraft {
  routineExerciseId: string;
  completed: boolean;
  sets: SetDraft[];
  note: string;
}

const str = (n: number | null | undefined) => (n == null ? '' : String(n).replace('.', ','));

function initialExercises(session: RoutineSession, log: WorkoutLog | null): ExerciseLogDraft[] {
  return session.exercises.map((e) => {
    const prev = log?.exercises.find((x) => x.routineExerciseId === e.id);
    if (prev) {
      return {
        routineExerciseId: e.id,
        completed: prev.completed,
        note: prev.note ?? '',
        sets: prev.sets.map((s) => ({
          reps: str(s.reps),
          loadKg: str(s.loadKg),
        })),
      };
    }
    const count = Math.min(Math.max(e.sets ?? 1, 1), 10);
    return {
      routineExerciseId: e.id,
      completed: true,
      note: '',
      sets: Array.from({ length: count }, () => ({ reps: '', loadKg: '' })),
    };
  });
}

function WorkoutForm({
  session,
  date,
  log,
  busy,
  onSave,
  onCancel,
}: {
  session: RoutineSession;
  date: string;
  log: WorkoutLog | null;
  busy: boolean;
  onSave: (body: WorkoutLogInput) => void;
  onCancel: () => void;
}) {
  const [status, setStatus] = useState<Exclude<WorkoutStatus, 'skipped'>>(log?.status === 'partial' ? 'partial' : 'completed');
  const [v, setV] = useState({
    durationMin: str(log?.durationMin),
    perceivedEffort: str(log?.perceivedEffort),
    rating: str(log?.rating),
    comment: log?.comment ?? '',
  });
  const [exercises, setExercises] = useState<ExerciseLogDraft[]>(() => initialExercises(session, log));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const setEx = (i: number, fn: (e: ExerciseLogDraft) => ExerciseLogDraft) => setExercises((xs) => xs.map((x, j) => (j === i ? fn(x) : x)));

  const submit = () => {
    const parsed = workoutLogInputSchema.safeParse({
      date,
      sessionId: session.id,
      status,
      ...v,
      exercises: exercises.map((e) => ({
        routineExerciseId: e.routineExerciseId,
        completed: e.completed,
        note: e.note,
        sets: e.completed ? e.sets.filter((s) => s.reps.trim() || s.loadKg.trim()) : [],
      })),
    });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    onSave(parsed.data);
  };

  return (
    <div className="space-y-4">
      <FormField id="log-status" label="¿Cómo te fue?">
        <Select id="log-status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
          <option value="completed">La hice completa</option>
          <option value="partial">La hice a medias</option>
        </Select>
      </FormField>

      <ol className="space-y-3">
        {session.exercises.map((e, i) => {
          const x = exercises[i];
          if (!x) return null;
          return (
            <li key={e.id} className="space-y-2 rounded-md border p-3 text-sm">
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-1" checked={x.completed} onChange={(ev) => setEx(i, (y) => ({ ...y, completed: ev.target.checked }))} />
                <span>
                  <span className="font-medium">{e.exerciseName}</span>
                  {prescription(e) && <span className="block text-muted-foreground">{prescription(e)}</span>}
                </span>
              </label>
              {x.completed && (
                <div className="space-y-2">
                  {x.sets.map((st, si) => (
                    <div key={si} className="grid grid-cols-[3.5rem_1fr_1fr_auto] items-center gap-2">
                      <span className="text-xs text-muted-foreground">Serie {si + 1}</span>
                      <Input
                        aria-label={`Repeticiones de la serie ${si + 1}`}
                        inputMode="numeric"
                        placeholder="Reps"
                        value={st.reps}
                        onChange={(ev) =>
                          setEx(i, (y) => ({
                            ...y,
                            sets: y.sets.map((z, k) => (k === si ? { ...z, reps: ev.target.value } : z)),
                          }))
                        }
                      />
                      <Input
                        aria-label={`Peso en kilos de la serie ${si + 1}`}
                        inputMode="decimal"
                        placeholder="kg"
                        value={st.loadKg}
                        onChange={(ev) =>
                          setEx(i, (y) => ({
                            ...y,
                            sets: y.sets.map((z, k) => (k === si ? { ...z, loadKg: ev.target.value } : z)),
                          }))
                        }
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Quitar la serie ${si + 1}`}
                        onClick={() =>
                          setEx(i, (y) => ({
                            ...y,
                            sets: y.sets.filter((_, k) => k !== si),
                          }))
                        }
                      >
                        ✕
                      </Button>
                    </div>
                  ))}
                  {Object.entries(errors)
                    .filter(([k]) => k.startsWith(`exercises.${i}.`))
                    .slice(0, 1)
                    .map(([k, msg]) => (
                      <p key={k} className="text-sm text-destructive">
                        {msg}
                      </p>
                    ))}
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={x.sets.length >= 50}
                    onClick={() =>
                      setEx(i, (y) => ({
                        ...y,
                        sets: [...y.sets, { reps: '', loadKg: '' }],
                      }))
                    }
                  >
                    Agregar serie
                  </Button>
                </div>
              )}
              <Input
                aria-label={`Nota sobre ${e.exerciseName}`}
                placeholder="Nota (opcional)"
                value={x.note}
                onChange={(ev) => setEx(i, (y) => ({ ...y, note: ev.target.value }))}
              />
            </li>
          );
        })}
      </ol>

      <div className="grid grid-cols-3 gap-2">
        <FormField id="log-duration" label="Minutos" error={errors.durationMin}>
          <Input id="log-duration" inputMode="numeric" value={v.durationMin} onChange={(e) => setV({ ...v, durationMin: e.target.value })} />
        </FormField>
        <FormField id="log-effort" label="Esfuerzo (1 a 10)" error={errors.perceivedEffort}>
          <Select id="log-effort" value={v.perceivedEffort} onChange={(e) => setV({ ...v, perceivedEffort: e.target.value })}>
            <option value="">—</option>
            {Array.from({ length: 10 }, (_, k) => (
              <option key={k + 1} value={String(k + 1)}>
                {k + 1}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id="log-rating" label="¿Te gustó? (1 a 5)" error={errors.rating}>
          <Select id="log-rating" value={v.rating} onChange={(e) => setV({ ...v, rating: e.target.value })}>
            <option value="">—</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={String(n)}>
                {n}
              </option>
            ))}
          </Select>
        </FormField>
      </div>
      <FormField id="log-comment" label="Comentario para tu profesional (opcional)" error={errors.comment}>
        <Textarea id="log-comment" rows={3} value={v.comment} onChange={(e) => setV({ ...v, comment: e.target.value })} />
      </FormField>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onCancel}>
          Cancelar
        </Button>
        <Button disabled={busy} onClick={submit}>
          Guardar
        </Button>
      </div>
    </div>
  );
}

function PortalHistory() {
  const logs = usePortalWorkoutHistory();
  const items = logs.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <Card>
      <CardContent className="pt-4">
        {logs.error && <Alert>{logs.error.message}</Alert>}
        {logs.isPending && <Loading />}
        {logs.data && items.length === 0 && <p className="text-sm text-muted-foreground">Todavía no has registrado entrenamientos.</p>}
        {items.length > 0 && (
          <ul className="divide-y">
            {items.map((l) => (
              <WorkoutLogCard key={l.id} log={l} />
            ))}
          </ul>
        )}
        {logs.hasNextPage && (
          <Button variant="outline" size="sm" disabled={logs.isFetchingNextPage} onClick={() => logs.fetchNextPage()}>
            {logs.isFetchingNextPage ? 'Cargando…' : 'Ver anteriores'}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
