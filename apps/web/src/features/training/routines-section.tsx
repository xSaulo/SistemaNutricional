import { type Routine, type RoutineContent, type RoutineSummary, ROUTINE_STATUS_LABELS, WORKOUT_STATUS_LABELS, type WorkoutLog } from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { useCan } from '@/features/auth/permissions';
import { api } from '@/lib/api';
import { formatDate, formatNumber } from '@/lib/format';
import { trainingKeys, useClientWorkouts, useRoutine, useRoutines, useRoutineTemplates } from './queries';
import { RoutineEditor } from './routine-editor';
import { RoutineView } from './routine-view';
import { Loading } from '@/components/loading';
import { confirmDialog, promptDialog } from '@/components/confirm-dialog';

const statusTone = (s: RoutineSummary['status']) => (s === 'active' ? 'primary' : s === 'draft' ? 'accent' : 'neutral');

function period(p: Pick<RoutineSummary, 'validFrom' | 'validTo'>): string {
  if (p.validFrom && p.validTo) return `Del ${formatDate(p.validFrom)} al ${formatDate(p.validTo)}`;
  if (p.validFrom) return `Desde el ${formatDate(p.validFrom)}`;
  if (p.validTo) return `Hasta el ${formatDate(p.validTo)}`;
  return '';
}

/**
 * Entrenamiento del cliente: la rutina vigente, los borradores, el historial y lo que registró.
 * Con `editId` abre directo el editor de ese borrador (D173: viene de «Nueva rutina» en Entrenamientos).
 */
export function RoutinesSection({
  clientId,
  editable,
  editId = null,
  onEditDone,
}: {
  clientId: string;
  editable: boolean;
  editId?: string | null;
  onEditDone?: () => void;
}) {
  const can = useCan();
  const qc = useQueryClient();
  const routines = useRoutines(clientId);
  const [selected, setSelected] = useState<string | null>(editId);
  const [editing, setEditing] = useState<string | null>(editable ? editId : null);
  useEffect(() => {
    if (!editId) return;
    setSelected(editId);
    if (editable) setEditing(editId);
    requestAnimationFrame(() => document.getElementById('secciones-cliente')?.scrollIntoView({ block: 'start' }));
  }, [editId, editable]);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const list = routines.data ?? [];
  const active = list.find((r) => r.status === 'active') ?? null;
  const drafts = list.filter((r) => r.status === 'draft');
  const history = list.filter((r) => r.status === 'archived');
  const shownId = editing ?? selected ?? active?.id ?? drafts[0]?.id ?? null;
  const shown = useRoutine(clientId, shownId);

  const refresh = (r?: Routine) => {
    if (r) qc.setQueryData(trainingKeys.routine(clientId, r.id), r);
    return qc.invalidateQueries({ queryKey: trainingKeys.routines(clientId) });
  };
  const create = useMutation({
    mutationFn: (fromId: string | null) => api<Routine>(`/clients/${clientId}/routines`, { method: 'POST', body: { fromId } }),
    onSuccess: async (r) => {
      await refresh(r);
      setCreating(false);
      setSelected(r.id);
      setEditing(r.id);
    },
  });
  const action = useMutation({
    mutationFn: ({ id, kind }: { id: string; kind: 'publish' | 'archive' }) => api<Routine>(`/clients/${clientId}/routines/${id}/${kind}`, { method: 'POST' }),
    onSuccess: async (r, { kind }) => {
      await refresh(r);
      setSelected(r.id);
      setNotice(kind === 'publish' ? 'Rutina publicada. Es la que ve el cliente desde hoy.' : 'Rutina archivada.');
    },
  });
  const toTemplate = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      api<Routine>(`/clients/${clientId}/routines/${id}/save-as-template`, { method: 'POST', body: { name } }),
    onSuccess: (t) => {
      qc.invalidateQueries({ queryKey: ['routine-templates'] });
      setNotice(`Se guardó la plantilla «${t.name}».`);
    },
  });
  const error = create.error ?? action.error ?? toTemplate.error;

  if (editing && shown.data && shown.data.id === editing && shown.data.status === 'draft') {
    return (
      <RoutineEditor
        key={editing}
        routine={shown.data}
        kind="client"
        onSave={async (content: RoutineContent) => {
          const r = await api<Routine>(`/clients/${clientId}/routines/${editing}`, { method: 'PUT', body: content });
          await refresh(r);
          return r;
        }}
        onClose={() => {
          setEditing(null);
          onEditDone?.();
        }}
      />
    );
  }

  const r = shown.data;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Rutina de entrenamiento</h2>
        {editable && !creating && (
          <Button
            onClick={() => {
              setNotice(null);
              setCreating(true);
            }}
          >
            Nueva rutina
          </Button>
        )}
      </div>
      {notice && <Alert tone="info">{notice}</Alert>}
      {error && <Alert>{error.message}</Alert>}
      {creating && <NewRoutineCard routines={list} pending={create.isPending} onCreate={(fromId) => create.mutate(fromId)} onCancel={() => setCreating(false)} />}

      {routines.isPending && <Loading />}
      {routines.error && <Alert>{routines.error.message}</Alert>}
      {routines.data && list.length === 0 && !creating && (
        <p className="text-muted-foreground">
          {editable ? 'Todavía no tiene rutina. Creá una vacía o a partir de una plantilla.' : 'Todavía no tiene rutina de entrenamiento.'}
        </p>
      )}

      {list.length > 0 && (
        <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
          <nav aria-label="Rutinas del cliente" className="space-y-4">
            <RoutineList title="Vigente" items={active ? [active] : []} current={shownId} onSelect={setSelected} empty="Ninguna publicada." />
            {drafts.length > 0 && <RoutineList title="Borradores" items={drafts} current={shownId} onSelect={setSelected} />}
            {history.length > 0 && <RoutineList title="Historial" items={history} current={shownId} onSelect={setSelected} />}
          </nav>

          <div className="min-w-0 space-y-4">
            {shown.isPending && shownId && <p className="text-muted-foreground">Cargando la rutina…</p>}
            {shown.error && <Alert>{shown.error.message}</Alert>}
            {r && (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold">
                      {r.name} <span className="text-sm font-normal text-muted-foreground">· versión {r.version}</span>
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      <Badge tone={statusTone(r.status)} className="mr-2">
                        {ROUTINE_STATUS_LABELS[r.status]}
                      </Badge>
                      {period(r)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {editable && r.status === 'draft' && (
                      <>
                        <Button variant="outline" onClick={() => setEditing(r.id)}>
                          Editar
                        </Button>
                        <Button
                          disabled={action.isPending}
                          onClick={async () => {
                            const ok = await confirmDialog({
                              title: `¿Publicar «${r.name}»?`,
                              description: active ? `La rutina vigente «${active.name}» pasa al historial.` : 'El cliente la verá en su portal.',
                              confirmLabel: 'Publicar',
                            });
                            if (ok) action.mutate({ id: r.id, kind: 'publish' });
                          }}
                        >
                          Publicar
                        </Button>
                      </>
                    )}
                    {editable && r.status !== 'draft' && (
                      <Button variant="outline" disabled={create.isPending} onClick={() => create.mutate(r.id)}>
                        Nueva versión
                      </Button>
                    )}
                    {can('training.routines.write') && (
                      <Button
                        variant="ghost"
                        disabled={toTemplate.isPending}
                        onClick={async () => {
                          const name = await promptDialog({
                            title: 'Guardar como plantilla',
                            label: 'Nombre de la plantilla',
                            defaultValue: r.name,
                            confirmLabel: 'Guardar plantilla',
                          });
                          if (name) toTemplate.mutate({ id: r.id, name });
                        }}
                      >
                        Guardar como plantilla
                      </Button>
                    )}
                    {editable && r.status !== 'archived' && (
                      <Button
                        variant="ghost"
                        disabled={action.isPending}
                        onClick={async () => {
                          const ok = await confirmDialog(
                            r.status === 'active'
                              ? {
                                  title: '¿Archivar la rutina vigente?',
                                  description: 'El cliente se queda sin rutina hasta que publiqués otra.',
                                  confirmLabel: 'Archivar',
                                  tone: 'danger',
                                }
                              : { title: '¿Descartar este borrador?', description: 'Queda en el historial.', confirmLabel: 'Descartar', tone: 'danger' },
                          );
                          if (ok) action.mutate({ id: r.id, kind: 'archive' });
                        }}
                      >
                        {r.status === 'active' ? 'Archivar' : 'Descartar'}
                      </Button>
                    )}
                  </div>
                </div>
                <RoutineView routine={r} />
              </>
            )}
          </div>
        </div>
      )}

      <WorkoutHistory clientId={clientId} />
    </div>
  );
}

function RoutineList({
  title,
  items,
  current,
  onSelect,
  empty,
}: {
  title: string;
  items: RoutineSummary[];
  current: string | null;
  onSelect: (id: string) => void;
  empty?: string;
}) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</p>
      {items.length === 0 && empty && <p className="text-sm text-muted-foreground">{empty}</p>}
      <ul className="space-y-1">
        {items.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              aria-current={current === r.id ? 'true' : undefined}
              onClick={() => onSelect(r.id)}
              className={`w-full rounded-2xl px-3 py-2.5 text-left text-sm transition-colors ${current === r.id ? 'bg-secondary font-semibold text-secondary-foreground' : 'hover:bg-muted'}`}
            >
              <span className="block truncate">{r.name}</span>
              <span className="block text-xs text-muted-foreground">
                Versión {r.version} · {r.sessionCount === 1 ? '1 sesión' : `${r.sessionCount} sesiones`}
                {r.status === 'archived' && r.validTo ? ` · hasta ${formatDate(r.validTo)}` : ''}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function NewRoutineCard({
  routines,
  pending,
  onCreate,
  onCancel,
}: {
  routines: RoutineSummary[];
  pending: boolean;
  onCreate: (fromId: string | null) => void;
  onCancel: () => void;
}) {
  const templates = useRoutineTemplates();
  const [from, setFrom] = useState('');
  return (
    <Card>
      <CardHeader>
        <CardTitle>Nueva rutina</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">Se crea como borrador. El cliente no la ve hasta que la publiqués.</p>
        <Select aria-label="Punto de partida" value={from} onChange={(e) => setFrom(e.target.value)}>
          <option value="">Rutina vacía</option>
          {(templates.data ?? []).length > 0 && (
            <optgroup label="Plantillas">
              {templates.data!.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </optgroup>
          )}
          {routines.length > 0 && (
            <optgroup label="Copiar una rutina anterior">
              {routines.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} · versión {r.version}
                </option>
              ))}
            </optgroup>
          )}
        </Select>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onCancel}>
            Cancelar
          </Button>
          <Button disabled={pending} onClick={() => onCreate(from || null)}>
            {pending ? 'Creando…' : 'Crear borrador'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// -----------------------------------------------------------------------------
// Lo que registró el cliente
// -----------------------------------------------------------------------------

export function workoutStatusTone(s: WorkoutLog['status']) {
  return s === 'completed' ? 'primary' : s === 'partial' ? 'accent' : 'neutral';
}

export function setsLine(sets: WorkoutLog['exercises'][number]['sets']): string {
  return sets
    .map((st) => [st.reps != null ? `${st.reps}` : null, st.loadKg != null ? `${formatNumber(st.loadKg)} kg` : null].filter(Boolean).join(' × '))
    .filter(Boolean)
    .join(' · ');
}

/** Un entrenamiento registrado, con su detalle por ejercicio. */
export function WorkoutLogCard({ log }: { log: WorkoutLog }) {
  const details = [
    log.durationMin != null ? `${log.durationMin} min` : null,
    log.perceivedEffort != null ? `esfuerzo ${log.perceivedEffort}/10` : null,
    log.rating != null ? `le gustó ${log.rating}/5` : null,
  ].filter(Boolean);
  return (
    <li className="space-y-1 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium first-letter:uppercase">{formatDate(log.performedOn)}</span>
        <span>· {log.sessionName}</span>
        <Badge tone={workoutStatusTone(log.status)}>{WORKOUT_STATUS_LABELS[log.status]}</Badge>
      </div>
      {details.length > 0 && <p className="text-muted-foreground">{details.join(' · ')}</p>}
      {log.comment && <p className="whitespace-pre-line">«{log.comment}»</p>}
      {log.exercises.length > 0 && (
        <ul className="space-y-0.5 text-muted-foreground">
          {log.exercises.map((e) => (
            <li key={e.routineExerciseId}>
              {e.completed ? '✓' : '✗'} {e.exerciseName}
              {setsLine(e.sets) && `: ${setsLine(e.sets)}`}
              {e.note && ` (${e.note})`}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function WorkoutHistory({ clientId }: { clientId: string }) {
  const logs = useClientWorkouts(clientId);
  const items = logs.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>Entrenamientos registrados</CardTitle>
      </CardHeader>
      <CardContent>
        {logs.error && <Alert>{logs.error.message}</Alert>}
        {logs.isPending && <Loading />}
        {logs.data && items.length === 0 && <p className="text-sm text-muted-foreground">El cliente todavía no ha registrado entrenamientos en su portal.</p>}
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
