import {
  addDaysIso,
  type RoutineSession,
  weekdayMondayZero,
  WORKOUT_STATUS_LABELS,
  type WorkoutDay,
  type WorkoutDaySession,
  type WorkoutLog,
  type WorkoutLogInput,
  workoutLogInputSchema,
  type WorkoutStatus,
} from '@sn/shared';
import { BedDouble, Check, ChevronDown, Dumbbell, PlayCircle } from 'lucide-react';
import { useRef, useState } from 'react';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { mondayOf, PdfButton } from '@/features/checklist/diet-day';
import { ExerciseMediaGallery } from '@/features/training/exercise-media';
import { usePortalTraining, usePortalTrainingWeek, usePortalWorkoutHistory, useWorkoutActions, type WorkoutAction } from '@/features/training/queries';
import { prescription, sessionDays } from '@/features/training/routine-view';
import { buildWeek, dayName, ExerciseStats, sessionGroup, StateChip, TrainingHero, TrainingIcon, TrainingWeekStrip, WeekDayCard, type WeekDayInfo, type WeekRoutine } from '@/features/training/week-view';
import { cn } from '@/lib/cn';
import { WorkoutLogCard, workoutStatusTone } from '@/features/training/routines-section';
import { formatDate } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { Loading } from '@/components/loading';
import { confirmDialog } from '@/components/confirm-dialog';

/** Entrenamiento en el portal: la rutina del día y el registro de lo hecho. */
export function PortalTrainingPage() {
  const [date, setDate] = useState('');
  const day = usePortalTraining(date);
  const actions = useWorkoutActions(date);
  const [showHistory, setShowHistory] = useState(false);
  const detailRef = useRef<HTMLDivElement>(null);
  const monday = day.data ? mondayOf(day.data.date) : '';
  const weekLogs = usePortalTrainingWeek(monday, monday ? addDaysIso(monday, 6) : '');
  const routine: WeekRoutine | null = day.data?.routine ? { ...day.data.routine, sessions: day.data.sessions.map((x) => x.session) } : null;
  const week = day.data ? buildWeek(routine, monday, day.data.today, weekLogs.data?.from === monday ? weekLogs.data.logs : []) : [];
  const select = (d: string) => setDate(d === day.data?.today ? '' : d);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">Entrenamiento</h1>
          <p className="text-sm text-muted-foreground">Tu semana, tus sesiones y lo que vas haciendo.</p>
        </div>
        {day.data?.routine && <PdfButton to="/portal-imprimir/entrenamiento" label="Bajar mi rutina en PDF" />}
      </div>
      {day.error && !day.data && <Alert>No pudimos cargar tu entrenamiento. Probá de nuevo en un momento.</Alert>}
      {day.isPending && <Loading />}
      {day.data && (
        <>
          {routine ? (
            <TrainingHero routine={routine} week={week} />
          ) : (
            <NoRoutine nextFrom={day.data.nextRoutineFrom} />
          )}
          <section aria-label="Semana" className="rounded-3xl border bg-gradient-to-b from-secondary/60 to-card p-3 shadow-sm">
            <TrainingWeekStrip week={week} selected={day.data.date} today={day.data.today} onSelect={select} />
          </section>
          <div ref={detailRef} className="scroll-mt-4">
            <TrainingDayView
              key={day.data.date}
              day={day.data}
              info={week.find((w) => w.date === day.data!.date)}
              busy={actions.isPending || day.isPlaceholderData}
              error={actions.error}
              onAction={(a) => actions.mutate(a)}
            />
          </div>
          {day.data.routine && (
            <section aria-label="Toda la semana" className="space-y-2">
              <h2 className="px-1 text-sm font-bold uppercase tracking-wide text-muted-foreground">Toda la semana</h2>
              <div className="stagger grid gap-2">
                {week.map((w) => (
                  <WeekDayCard
                    key={w.date}
                    day={w}
                    today={day.data!.today}
                    selected={w.date === day.data!.date}
                    onSelect={() => {
                      select(w.date);
                      detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                  />
                ))}
              </div>
              <FreeSessions routine={routine!} />
            </section>
          )}
        </>
      )}
      <div className="pt-2">
        <Button variant="outline" className="w-full" onClick={() => setShowHistory((v) => !v)}>
          {showHistory ? 'Ocultar lo que he registrado' : 'Ver lo que he registrado'}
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
        <p className="font-semibold">No tenés una rutina para este día.</p>
        <p className="text-muted-foreground">{nextFrom ? `Tu próxima rutina empieza el ${formatDate(nextFrom)}.` : 'Tu entrenador te la va a asignar pronto.'}</p>
      </div>
    </section>
  );
}

/** Sesiones sin día fijo: se hacen cuando el cliente quiera y se registran ese día. */
function FreeSessions({ routine }: { routine: WeekRoutine }) {
  const free = routine.sessions.filter((s) => s.daysOfWeek === 0);
  if (free.length === 0) return null;
  return (
    <div className="space-y-2 pt-2">
      <h2 className="px-1 text-sm font-bold uppercase tracking-wide text-muted-foreground">Sesiones libres</h2>
      <div className="grid gap-2 sm:grid-cols-2">
        {free.map((s) => (
          <div key={s.id} className="flex items-center gap-3 rounded-2xl border border-dashed border-primary/40 bg-secondary/40 p-3">
            <TrainingIcon text={`${sessionGroup(s)} ${s.name}`} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{s.name}</p>
              <p className="truncate text-xs text-muted-foreground">
                {sessionGroup(s)} · {s.exercises.length} {s.exercises.length === 1 ? 'ejercicio' : 'ejercicios'}
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-card px-2.5 py-1 text-xs font-semibold text-primary ring-1 ring-primary/20">Sin día fijo</span>
          </div>
        ))}
      </div>
      <p className="px-1 text-xs text-muted-foreground">Hacelas el día que quieras y registralas en ese día.</p>
    </div>
  );
}

function TrainingDayView({
  day,
  info,
  busy,
  error,
  onAction,
}: {
  day: WorkoutDay;
  info: WeekDayInfo | undefined;
  busy: boolean;
  error: Error | null;
  onAction: (a: WorkoutAction) => void;
}) {
  if (!day.routine) return null;
  const planned = day.sessions.filter((s) => s.planned);
  const others = day.sessions.filter((s) => !s.planned);
  const weekday = weekdayMondayZero(day.date);
  const isToday = day.date === day.today;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 px-1">
        <div>
          <h2 className="text-lg font-bold tracking-tight">{isToday ? 'Hoy' : dayName(weekday)}</h2>
          <p className="text-xs text-muted-foreground first-letter:uppercase">{formatDate(day.date)}</p>
        </div>
        {info && info.state !== 'rest' && <StateChip state={info.state} />}
      </div>
      {!day.editable && day.date < day.today && <p className="px-1 text-xs text-muted-foreground">Este día ya no se puede cambiar.</p>}
      {!day.editable && day.date > day.today && <p className="px-1 text-xs text-muted-foreground">Vas a poder registrarlo ese día.</p>}
      {error && <Alert>{error.message}</Alert>}
      {planned.length === 0 && (
        <div className="flex items-center gap-3 rounded-2xl bg-muted/60 p-4 text-sm">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-card text-muted-foreground shadow-sm">
            <BedDouble aria-hidden className="size-6" />
          </span>
          <div>
            <p className="font-semibold">Día de descanso</p>
            <p className="text-muted-foreground">{others.length > 0 && day.editable ? 'Si entrenaste igual, registralo en una de las sesiones de abajo.' : 'Descansar también es parte del plan.'}</p>
          </div>
        </div>
      )}
      <div className="stagger space-y-3">
        {planned.map((s) => (
          <SessionCard key={s.session.id} item={s} day={day} busy={busy} onAction={onAction} />
        ))}
      </div>
      {others.length > 0 && (planned.length === 0 ? day.editable : true) && (
        <details className="group rounded-2xl" open={planned.length === 0 && others.some((o) => o.log)}>
          <summary className="cursor-pointer list-none px-1 py-1 text-xs font-bold uppercase tracking-wide text-muted-foreground hover:text-foreground">
            Otras sesiones de tu rutina ({others.length})
            <ChevronDown aria-hidden className="ml-1 inline size-4 transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-2 space-y-3">
            {others.map((s) => (
              <SessionCard key={s.session.id} item={s} day={day} busy={busy} onAction={onAction} collapsed />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function SessionCard({
  item,
  day,
  busy,
  onAction,
  collapsed = false,
}: {
  item: WorkoutDaySession;
  day: WorkoutDay;
  busy: boolean;
  onAction: (a: WorkoutAction) => void;
  collapsed?: boolean;
}) {
  const { session, log } = item;
  const [open, setOpen] = useState(!collapsed || !!log);
  const [form, setForm] = useState(false);
  const [howTo, setHowTo] = useState<string | null>(null);
  const group = sessionGroup(session);

  return (
    <div className={cn('overflow-hidden rounded-3xl border bg-card shadow-sm', log?.status === 'completed' && 'border-primary/40')}>
      <div className={cn('flex items-center gap-3 p-4', log?.status === 'completed' ? 'bg-gradient-to-r from-secondary to-card' : 'bg-gradient-to-r from-muted/60 to-card')}>
        <TrainingIcon text={`${group} ${session.name}`} className="size-12" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-bold">{session.name}</p>
          <p className="truncate text-xs text-muted-foreground">{[group !== session.name ? group : null, sessionDays(session.daysOfWeek), session.scheduledTime].filter(Boolean).join(' · ')}</p>
        </div>
        {log ? <Badge tone={workoutStatusTone(log.status)}>{WORKOUT_STATUS_LABELS[log.status]}</Badge> : item.planned ? <Badge>Pendiente</Badge> : null}
      </div>
      <div className="space-y-3 p-4 pt-2">
        {!open ? (
          <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
            Ver la sesión
          </Button>
        ) : form ? (
          <WorkoutForm
            session={session}
            date={day.date}
            log={log}
            busy={busy}
            onCancel={() => setForm(false)}
            onSave={(body) => {
              onAction({ kind: 'log', body });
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
                const done = log?.exercises.find((x) => x.routineExerciseId === e.id)?.completed;
                return (
                  <li key={e.id} className="flex gap-3 py-3">
                    <div className="relative">
                      <TrainingIcon text={`${e.primaryMuscle ?? ''} ${e.exerciseName}`} className="size-11" />
                      <span className="absolute -left-1.5 -top-1.5 grid min-w-5 place-items-center rounded-full bg-card px-1 text-[10px] font-bold text-muted-foreground shadow ring-1 ring-border">
                        {e.blockLabel ?? i + 1}
                      </span>
                      {done && (
                        <span className="absolute -bottom-1 -right-1 grid size-5 animate-pop place-items-center rounded-full bg-primary text-primary-foreground shadow">
                          <Check aria-hidden className="size-3" strokeWidth={3} />
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="font-semibold leading-tight">{e.exerciseName}</p>
                      {e.primaryMuscle && <p className="text-xs text-muted-foreground">{e.primaryMuscle}</p>}
                      <ExerciseStats e={e} />
                      {e.notes && <p className="mt-1 whitespace-pre-line text-xs text-muted-foreground">{e.notes}</p>}
                      {(media.length > 0 || instructions) &&
                        (howTo === e.id ? (
                          <div className="mt-2 animate-enter space-y-2">
                            {instructions && <p className="whitespace-pre-line">{instructions}</p>}
                            <ExerciseMediaGallery media={media} />
                            <button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={() => setHowTo(null)}>
                              Ocultar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                            onClick={() => setHowTo(e.id)}
                          >
                            <PlayCircle aria-hidden className="size-3.5" />
                            Cómo se hace
                          </button>
                        ))}
                    </div>
                  </li>
                );
              })}
            </ol>
            {log && <LoggedSummary log={log} />}
            {day.editable && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={busy} onClick={() => setForm(true)}>
                  {log ? 'Cambiar registro' : 'Registrar la sesión'}
                </Button>
                {!log && item.planned && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => onAction({ kind: 'log', body: workoutLogInputSchema.parse({ date: day.date, sessionId: session.id, status: 'skipped' }) })}
                  >
                    No la hice
                  </Button>
                )}
                {log && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={async () => {
                      if (await confirmDialog({ title: '¿Borrar este registro?', confirmLabel: 'Borrar registro', tone: 'danger' })) onAction({ kind: 'remove', body: { date: day.date, sessionId: session.id } });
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
    </div>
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
      return { routineExerciseId: e.id, completed: prev.completed, note: prev.note ?? '', sets: prev.sets.map((s) => ({ reps: str(s.reps), loadKg: str(s.loadKg) })) };
    }
    const count = Math.min(Math.max(e.sets ?? 1, 1), 10);
    return { routineExerciseId: e.id, completed: true, note: '', sets: Array.from({ length: count }, () => ({ reps: '', loadKg: '' })) };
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
                        onChange={(ev) => setEx(i, (y) => ({ ...y, sets: y.sets.map((z, k) => (k === si ? { ...z, reps: ev.target.value } : z)) }))}
                      />
                      <Input
                        aria-label={`Peso en kilos de la serie ${si + 1}`}
                        inputMode="decimal"
                        placeholder="kg"
                        value={st.loadKg}
                        onChange={(ev) => setEx(i, (y) => ({ ...y, sets: y.sets.map((z, k) => (k === si ? { ...z, loadKg: ev.target.value } : z)) }))}
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Quitar la serie ${si + 1}`}
                        onClick={() => setEx(i, (y) => ({ ...y, sets: y.sets.filter((_, k) => k !== si) }))}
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
                  <Button variant="outline" size="sm" disabled={x.sets.length >= 50} onClick={() => setEx(i, (y) => ({ ...y, sets: [...y.sets, { reps: '', loadKg: '' }] }))}>
                    Agregar serie
                  </Button>
                </div>
              )}
              <Input aria-label={`Nota sobre ${e.exerciseName}`} placeholder="Nota (opcional)" value={x.note} onChange={(ev) => setEx(i, (y) => ({ ...y, note: ev.target.value }))} />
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
