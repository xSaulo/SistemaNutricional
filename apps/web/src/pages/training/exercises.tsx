import {
  EXERCISE_DIFFICULTIES,
  EXERCISE_IMAGE_MAX_BYTES,
  EXERCISE_IMAGE_TYPES,
  EXERCISE_MEDIA_MAX,
  type Exercise,
  type ExerciseDifficulty,
  type ExerciseMedia,
  exerciseInputSchema,
  exerciseVideoInputSchema,
  type MuscleGroup,
} from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { FormField } from '@/components/form-field';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useCan } from '@/features/auth/permissions';
import { useDebounced } from '@/features/nutrition/queries';
import { ExerciseMediaGallery } from '@/features/training/exercise-media';
import { trainingKeys, useExercise, useExerciseSearch, useMuscleGroups } from '@/features/training/queries';
import { api, fieldErrorsOf } from '@/lib/api';
import { formatBytes } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { Dumbbell, ImageIcon, PlayCircle, Search } from 'lucide-react';
import { EmptyState } from '@/components/empty-state';
import { Loading } from '@/components/loading';
import { DataPanel, PanelFooter, PanelToolbar, SearchField } from '@/components/data-panel';
import { BackButton } from '@/components/back-button';
import { confirmDialog } from '@/components/confirm-dialog';

export function muscleLine(e: Pick<Exercise, 'primaryMuscleGroup' | 'secondaryMuscleGroups'>): string {
  return [e.primaryMuscleGroup?.name, ...e.secondaryMuscleGroups.map((m) => m.name)].filter(Boolean).join(', ');
}

/** Biblioteca de ejercicios: la de la plataforma y los propios del equipo. */
export function ExercisesPage() {
  const can = useCan();
  const manage = can('training.exercises.manage');
  const muscles = useMuscleGroups();
  const [q, setQ] = useState('');
  const [muscle, setMuscle] = useState('');
  const [scope, setScope] = useState<'all' | 'own'>('all');
  const [inactive, setInactive] = useState(false);
  const [view, setView] = useState<{ kind: 'detail'; id: string } | { kind: 'form'; exercise: Exercise | null } | null>(null);
  const term = useDebounced(q.trim());
  const list = useExerciseSearch({ q: term, muscle, scope, includeInactive: inactive });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  if (view?.kind === 'form') {
    return <ExerciseForm exercise={view.exercise} onDone={(saved) => setView(saved ? { kind: 'detail', id: saved.id } : null)} />;
  }
  if (view?.kind === 'detail') {
    return (
      <ExerciseDetail
        id={view.id}
        manage={manage}
        onBack={() => setView(null)}
        onEdit={(e) => setView({ kind: 'form', exercise: e })}
        onCopied={(e) => setView({ kind: 'detail', id: e.id })}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ejercicios"
        description="La biblioteca de la plataforma y los ejercicios propios de tu equipo, con imágenes y videos."
        actions={manage && <Button onClick={() => setView({ kind: 'form', exercise: null })}>Nuevo ejercicio</Button>}
      />
      <DataPanel label="Ejercicios">
        <PanelToolbar>
          <SearchField value={q} onChange={setQ} placeholder="Buscar por nombre…" label="Buscar ejercicios" />
          <Select aria-label="Músculo" className="h-10 sm:w-48" value={muscle} onChange={(e) => setMuscle(e.target.value)}>
            <option value="">Todos los músculos</option>
            {(muscles.data ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
          <Select aria-label="Origen" className="h-10 sm:w-44" value={scope} onChange={(e) => setScope(e.target.value as 'all' | 'own')}>
            <option value="all">Todos</option>
            <option value="own">Solo los propios</option>
          </Select>
          {manage && (
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input type="checkbox" className="size-4 accent-primary" checked={inactive} onChange={(e) => setInactive(e.target.checked)} />
              Ver archivados
            </label>
          )}
        </PanelToolbar>

        <div className="p-3 sm:p-4">
          {list.error && <Alert>{list.error.message}</Alert>}
          {list.isPending && <Loading />}
          {list.data && items.length === 0 && (
            <EmptyState
              className="border-0 shadow-none"
              icon={Dumbbell}
              title="Sin resultados"
              description="No hay ejercicios con esos filtros. Probá con otra palabra o con todos los músculos."
            />
          )}
          {items.length > 0 && (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((e) => {
                const video = e.media.some((m) => m.kind === 'video');
                const image = e.media.some((m) => m.kind === 'image');
                return (
                  <li key={e.id}>
                    <button
                      type="button"
                      className="flex h-full w-full flex-col gap-3 rounded-xl border bg-card p-4 text-left transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
                      onClick={() => setView({ kind: 'detail', id: e.id })}
                    >
                      <div className="flex items-start gap-3">
                        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-secondary text-primary">
                          <Dumbbell className="size-5" aria-hidden />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold leading-snug">{e.name}</p>
                          <p className="text-sm text-muted-foreground">
                            {[muscleLine(e), e.equipment].filter(Boolean).join(' · ') || 'Sin músculos indicados'}
                          </p>
                        </div>
                      </div>
                      <div className="mt-auto flex flex-wrap items-center gap-1">
                        {e.difficulty && <Badge>{EXERCISE_DIFFICULTIES[e.difficulty]}</Badge>}
                        {!e.isPlatform && <Badge tone="primary">Propio</Badge>}
                        {!e.isActive && <Badge>Archivado</Badge>}
                        {video && (
                          <Badge tone="danger">
                            <PlayCircle className="size-3.5" aria-hidden />
                            Video
                          </Badge>
                        )}
                        {image && (
                          <Badge tone="info">
                            <ImageIcon className="size-3.5" aria-hidden />
                            Imagen
                          </Badge>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {items.length > 0 && (
          <PanelFooter>
            <span>
              {items.length === 1 ? '1 ejercicio' : `${items.length} ejercicios`}
              {list.hasNextPage ? ' mostrados' : ''}
            </span>
            {list.hasNextPage && (
              <Button variant="outline" size="sm" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
                {list.isFetchingNextPage ? 'Cargando…' : 'Ver más'}
              </Button>
            )}
          </PanelFooter>
        )}
      </DataPanel>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Detalle, con sus imágenes y videos
// -----------------------------------------------------------------------------

function ExerciseDetail({
  id,
  manage,
  onBack,
  onEdit,
  onCopied,
}: {
  id: string;
  manage: boolean;
  onBack: () => void;
  onEdit: (e: Exercise) => void;
  onCopied: (e: Exercise) => void;
}) {
  const qc = useQueryClient();
  const exercise = useExercise(id);
  const refresh = (e: Exercise) => {
    qc.setQueryData(trainingKeys.exercise(e.id), e);
    qc.invalidateQueries({ queryKey: ['exercises', 'search'] });
  };
  const copy = useMutation({
    mutationFn: () => api<Exercise>(`/exercises/${id}/copy`, { method: 'POST' }),
    onSuccess: (e) => {
      refresh(e);
      onCopied(e);
    },
  });
  const removeMedia = useMutation({
    mutationFn: (m: ExerciseMedia) => api<Exercise>(`/exercises/${id}/media/${m.id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
  const toggle = useMutation({
    mutationFn: (isActive: boolean) => api<Exercise>(`/exercises/${id}`, { method: 'PATCH', body: { isActive } }),
    onSuccess: refresh,
  });

  const back = (
    <BackButton onClick={onBack} where="a Ejercicios" />
  );
  if (exercise.isPending) return <Loading />;
  if (exercise.error) {
    return (
      <div className="space-y-4">
        {back}
        <Alert>{exercise.error.message}</Alert>
      </div>
    );
  }
  const e = exercise.data;
  const ownEditable = manage && !e.isPlatform;
  const error = copy.error ?? removeMedia.error ?? toggle.error;

  return (
    <div className="space-y-6">
      {back}
      <PageHeader
        title={e.name}
        description={[muscleLine(e), e.equipment, e.difficulty ? EXERCISE_DIFFICULTIES[e.difficulty] : null].filter(Boolean).join(' · ')}
        actions={
          manage && (
            <>
              {ownEditable && (
                <Button variant="outline" onClick={() => onEdit(e)}>
                  Editar
                </Button>
              )}
              <Button variant={e.isPlatform ? 'default' : 'ghost'} disabled={copy.isPending} onClick={() => copy.mutate()}>
                {e.isPlatform ? 'Crear copia propia' : 'Duplicar'}
              </Button>
              {ownEditable && (
                <Button variant="ghost" disabled={toggle.isPending} onClick={() => toggle.mutate(!e.isActive)}>
                  {e.isActive ? 'Archivar' : 'Restaurar'}
                </Button>
              )}
            </>
          )
        }
      />
      <div className="flex flex-wrap gap-1">
        {e.isPlatform ? <Badge>De la plataforma</Badge> : <Badge tone="primary">Propio</Badge>}
        {!e.isActive && <Badge>Archivado: no se ofrece en rutinas nuevas</Badge>}
      </div>
      {error && <Alert>{error.message}</Alert>}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Instrucciones</CardTitle>
          </CardHeader>
          <CardContent>
            {e.instructions ? (
              <p className="whitespace-pre-line text-sm">{e.instructions}</p>
            ) : (
              <p className="text-sm text-muted-foreground">Sin instrucciones.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Imágenes y videos</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {e.media.length === 0 && <p className="text-sm text-muted-foreground">Todavía no tiene imágenes ni videos.</p>}
            <ExerciseMediaGallery
              media={e.media}
              onRemove={
                manage
                  ? async (m) => {
                      if (await confirmDialog({ title: '¿Quitar este archivo del ejercicio?', confirmLabel: 'Quitar archivo', tone: 'danger' })) removeMedia.mutate(m);
                    }
                  : undefined
              }
            />
            {manage && e.media.length < EXERCISE_MEDIA_MAX && <AddMedia exercise={e} onSaved={refresh} />}
            {manage && e.isPlatform && (
              <p className="text-xs text-muted-foreground">Las imágenes y videos que agregués aquí solo los ve tu equipo y tus clientes.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function AddMedia({ exercise, onSaved }: { exercise: Exercise; onSaved: (e: Exercise) => void }) {
  const [url, setUrl] = useState('');
  const [caption, setCaption] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const fileRef = useRef<HTMLInputElement>(null);

  const video = useMutation({
    mutationFn: (body: unknown) => api<Exercise>(`/exercises/${exercise.id}/videos`, { method: 'POST', body }),
    onSuccess: (e) => {
      onSaved(e);
      setUrl('');
      setCaption('');
    },
    onError: (err) => setErrors(fieldErrorsOf(err)),
  });
  const image = useMutation({
    mutationFn: (file: File) => {
      const qs = caption.trim() ? `?${new URLSearchParams({ caption: caption.trim() })}` : '';
      return api<Exercise>(`/exercises/${exercise.id}/images${qs}`, { method: 'POST', raw: file });
    },
    onSuccess: (e) => {
      onSaved(e);
      setCaption('');
    },
  });

  const pickFile = (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    if (!(EXERCISE_IMAGE_TYPES as readonly string[]).includes(file.type)) return setErrors({ file: 'Subí una imagen PNG, JPG o WebP.' });
    if (file.size > EXERCISE_IMAGE_MAX_BYTES) return setErrors({ file: `La imagen pesa más de ${formatBytes(EXERCISE_IMAGE_MAX_BYTES)}.` });
    setErrors({});
    image.mutate(file);
  };

  return (
    <div className="space-y-3 border-t pt-4">
      <p className="text-sm font-medium">Agregar</p>
      {(video.error || image.error) && !errors.url && <Alert>{(video.error ?? image.error)?.message}</Alert>}
      <FormField id="media-caption" label="Descripción (opcional)" error={errors.caption}>
        <Input id="media-caption" placeholder="Vista lateral, versión con mancuernas…" value={caption} onChange={(e) => setCaption(e.target.value)} />
      </FormField>
      <FormField id="media-url" label="Enlace de YouTube" error={errors.url}>
        <div className="flex gap-2">
          <Input
            id="media-url"
            inputMode="url"
            placeholder="https://youtu.be/…"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            aria-invalid={!!errors.url}
          />
          <Button
            variant="outline"
            disabled={video.isPending || !url.trim()}
            onClick={() => {
              const parsed = exerciseVideoInputSchema.safeParse({ url, caption });
              if (!parsed.success) return setErrors(zodFieldErrors(parsed.error));
              setErrors({});
              video.mutate(parsed.data);
            }}
          >
            Agregar video
          </Button>
        </div>
      </FormField>
      <div className="space-y-1">
        <input ref={fileRef} type="file" accept={EXERCISE_IMAGE_TYPES.join(',')} className="hidden" onChange={(e) => pickFile(e.target.files?.[0])} />
        <Button variant="outline" disabled={image.isPending} onClick={() => fileRef.current?.click()}>
          {image.isPending ? 'Subiendo…' : 'Subir imagen'}
        </Button>
        <p className="text-xs text-muted-foreground">PNG, JPG o WebP de hasta {formatBytes(EXERCISE_IMAGE_MAX_BYTES)}.</p>
        {errors.file && <p className="text-sm text-destructive">{errors.file}</p>}
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Formulario de un ejercicio propio
// -----------------------------------------------------------------------------

function ExerciseForm({ exercise, onDone }: { exercise: Exercise | null; onDone: (saved: Exercise | null) => void }) {
  const qc = useQueryClient();
  const muscles = useMuscleGroups();
  const [v, setV] = useState({
    name: exercise?.name ?? '',
    primaryMuscleGroupId: exercise?.primaryMuscleGroup?.id ?? '',
    equipment: exercise?.equipment ?? '',
    difficulty: (exercise?.difficulty ?? '') as ExerciseDifficulty | '',
    instructions: exercise?.instructions ?? '',
  });
  const [secondary, setSecondary] = useState<Set<string>>(new Set(exercise?.secondaryMuscleGroups.map((m) => m.id) ?? []));
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: (body: unknown) =>
      exercise ? api<Exercise>(`/exercises/${exercise.id}`, { method: 'PATCH', body }) : api<Exercise>('/exercises', { method: 'POST', body }),
    onSuccess: (e) => {
      qc.setQueryData(trainingKeys.exercise(e.id), e);
      qc.invalidateQueries({ queryKey: trainingKeys.exercises });
      onDone(e);
    },
    onError: (err) => setErrors(fieldErrorsOf(err)),
  });

  const submit = () => {
    const parsed = exerciseInputSchema.safeParse({
      ...v,
      primaryMuscleGroupId: v.primaryMuscleGroupId || null,
      difficulty: v.difficulty || null,
      secondaryMuscleGroupIds: [...secondary].filter((id) => id !== v.primaryMuscleGroupId),
    });
    if (!parsed.success) return setErrors(zodFieldErrors(parsed.error));
    setErrors({});
    save.mutate(parsed.data);
  };

  const groups: MuscleGroup[] = muscles.data ?? [];
  return (
    <div className="space-y-6">
      <PageHeader
        title={exercise ? `Editar ${exercise.name}` : 'Nuevo ejercicio'}
        description="Solo lo ve tu equipo. Las imágenes y videos se agregan después de guardarlo."
      />
      {save.error && Object.keys(errors).length === 0 && <Alert>{save.error.message}</Alert>}
      <Card>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-2">
          <FormField id="ex-name" label="Nombre" error={errors.name}>
            <Input id="ex-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} aria-invalid={!!errors.name} />
          </FormField>
          <FormField id="ex-equipment" label="Equipo (opcional)" error={errors.equipment}>
            <Input
              id="ex-equipment"
              placeholder="Mancuernas, banda, peso corporal…"
              value={v.equipment}
              onChange={(e) => setV({ ...v, equipment: e.target.value })}
            />
          </FormField>
          <FormField id="ex-primary" label="Músculo principal" error={errors.primaryMuscleGroupId}>
            <Select id="ex-primary" value={v.primaryMuscleGroupId} onChange={(e) => setV({ ...v, primaryMuscleGroupId: e.target.value })}>
              <option value="">Sin indicar</option>
              {groups.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField id="ex-difficulty" label="Dificultad" error={errors.difficulty}>
            <Select id="ex-difficulty" value={v.difficulty} onChange={(e) => setV({ ...v, difficulty: e.target.value as ExerciseDifficulty | '' })}>
              <option value="">Sin indicar</option>
              {(Object.keys(EXERCISE_DIFFICULTIES) as ExerciseDifficulty[]).map((d) => (
                <option key={d} value={d}>
                  {EXERCISE_DIFFICULTIES[d]}
                </option>
              ))}
            </Select>
          </FormField>
          <fieldset className="sm:col-span-2">
            <legend className="mb-2 text-sm font-medium">Músculos secundarios</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {groups
                .filter((m) => m.id !== v.primaryMuscleGroupId)
                .map((m) => (
                  <label key={m.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={secondary.has(m.id)}
                      onChange={(e) => {
                        const next = new Set(secondary);
                        if (e.target.checked) next.add(m.id);
                        else next.delete(m.id);
                        setSecondary(next);
                      }}
                    />
                    {m.name}
                  </label>
                ))}
            </div>
            {errors.secondaryMuscleGroupIds && <p className="mt-1 text-sm text-destructive">{errors.secondaryMuscleGroupIds}</p>}
          </fieldset>
          <div className="sm:col-span-2">
            <FormField id="ex-instructions" label="Instrucciones (opcional)" error={errors.instructions}>
              <Textarea id="ex-instructions" rows={6} value={v.instructions} onChange={(e) => setV({ ...v, instructions: e.target.value })} />
            </FormField>
          </div>
        </CardContent>
      </Card>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={() => onDone(exercise)}>
          Cancelar
        </Button>
        <Button disabled={save.isPending} onClick={submit}>
          {save.isPending ? 'Guardando…' : exercise ? 'Guardar cambios' : 'Crear ejercicio'}
        </Button>
      </div>
    </div>
  );
}
