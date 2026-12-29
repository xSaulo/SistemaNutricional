import {
  type RoutineSession,
  WORKOUT_STATUS_LABELS,
  type WorkoutDay,
  type WorkoutDaySession,
  type WorkoutLog,
  type WorkoutLogInput,
  workoutLogInputSchema,
  type WorkoutStatus,
} from '@sn/shared';
import { useState } from 'react';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { DayNav } from '@/features/checklist/checklist-day';
import { PdfButton } from '@/features/checklist/diet-day';
import { ExerciseMediaGallery } from '@/features/training/exercise-media';
import { usePortalTraining, usePortalWorkoutHistory, useWorkoutActions, type WorkoutAction } from '@/features/training/queries';
import { prescription, SessionExercises, sessionDays } from '@/features/training/routine-view';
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

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">Entrenamiento</h1>
          <p className="text-sm text-muted-foreground">Tu rutina y lo que vas haciendo.</p>
        </div>
        {day.data?.routine && <PdfButton to="/portal-imprimir/entrenamiento" label="Bajar mi rutina en PDF" />}
      </div>
      {day.error && !day.data && <Alert>No pudimos cargar tu entrenamiento. Probá de nuevo en un momento.</Alert>}
      {day.isPending && <Loading />}
      {day.data && (
        <>
          <DayNav date={day.data.date} today={day.data.today} onChange={(d) => setDate(d === day.data!.today ? '' : d)} />
          <TrainingDayView day={day.data} busy={actions.isPending || day.isPlaceholderData} error={actions.error} onAction={(a) => actions.mutate(a)} />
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

function TrainingDayView({
  day,
  busy,
  error,
  onAction,
}: {
  day: WorkoutDay;
  busy: boolean;
  error: Error | null;
  onAction: (a: WorkoutAction) => void;
}) {
  if (!day.routine) {
    return (
      <Card>
        <CardContent className="space-y-1 py-6 text-sm">
          <p>No tenés una rutina de entrenamiento para este día.</p>
          {day.nextRoutineFrom && <p className="text-muted-foreground">Tu próxima rutina empieza el {formatDate(day.nextRoutineFrom)}.</p>}
        </CardContent>
      </Card>
    );
  }
  const planned = day.sessions.filter((s) => s.planned);
  const others = day.sessions.filter((s) => !s.planned);
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-1 pt-6 text-sm">
          <p className="font-medium">{day.routine.name}</p>
          {day.routine.goal && <p className="text-muted-foreground">Objetivo: {day.routine.goal}</p>}
          {day.routine.notes && <p className="whitespace-pre-line">{day.routine.notes}</p>}
          {!day.editable && <p className="text-muted-foreground">Este día ya no se puede cambiar.</p>}
        </CardContent>
      </Card>
      {error && <Alert>{error.message}</Alert>}
      {planned.length === 0 && <p className="text-sm text-muted-foreground">Hoy no te toca ninguna sesión. Si entrenaste igual, registralo en una de las sesiones de abajo.</p>}
      {planned.map((s) => (
        <SessionCard key={s.session.id} item={s} day={day} busy={busy} onAction={onAction} />
      ))}
      {others.length > 0 && (
        <>
          <p className="pt-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Otras sesiones de tu rutina</p>
          {others.map((s) => (
            <SessionCard key={s.session.id} item={s} day={day} busy={busy} onAction={onAction} collapsed />
          ))}
        </>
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

  return (
    <Card>
      <CardHeader className="space-y-1">
        <div className="flex items-start justify-between gap-2">
          <CardTitle>{session.name}</CardTitle>
          {log ? <Badge tone={workoutStatusTone(log.status)}>{WORKOUT_STATUS_LABELS[log.status]}</Badge> : item.planned ? <Badge>Pendiente</Badge> : null}
        </div>
        <p className="text-sm text-muted-foreground">{[sessionDays(session.daysOfWeek), session.scheduledTime, session.focus].filter(Boolean).join(' · ')}</p>
      </CardHeader>
      <CardContent className="space-y-3">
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
            <SessionExercises
              session={session}
              extra={(e) => {
                const media = day.media[e.exerciseId] ?? [];
                const instructions = day.instructions[e.exerciseId];
                if (media.length === 0 && !instructions) return null;
                return howTo === e.id ? (
                  <div className="mt-2 space-y-2">
                    {instructions && <p className="whitespace-pre-line">{instructions}</p>}
                    <ExerciseMediaGallery media={media} />
                    <button type="button" className="text-xs text-primary hover:underline" onClick={() => setHowTo(null)}>
                      Ocultar
                    </button>
                  </div>
                ) : (
                  <button type="button" className="mt-1 text-xs text-primary hover:underline" onClick={() => setHowTo(e.id)}>
                    Cómo se hace
                  </button>
                );
              }}
            />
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
      </CardContent>
    </Card>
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
