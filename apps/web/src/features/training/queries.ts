import type { Exercise, MuscleGroup, Page, Routine, RoutineEditorSettings, RoutineExerciseField, RoutineSummary, TrainingClientRow, TrainingClientsQuery, WorkoutDay, WorkoutLog, WorkoutWeek, WorkoutLogDelete, WorkoutLogInput } from '@sn/shared';
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export const trainingKeys = {
  muscles: ['muscle-groups'] as const,
  exercises: ['exercises'] as const,
  exerciseSearch: (q: string, muscle: string, scope: string, inactive: boolean) => ['exercises', 'search', q, muscle, scope, inactive] as const,
  exercise: (id: string) => ['exercises', 'one', id] as const,
  clients: ['training', 'clients'] as const,
  routines: (clientId: string) => ['client', clientId, 'routines'] as const,
  routine: (clientId: string, id: string) => ['client', clientId, 'routines', id] as const,
  templates: (archived: boolean) => ['routine-templates', archived] as const,
  template: (id: string) => ['routine-templates', 'one', id] as const,
  clientWorkouts: (clientId: string) => ['client', clientId, 'workouts'] as const,
  portalDay: (date: string) => ['portal', 'training', date] as const,
  portalHistory: ['portal', 'training', 'history'] as const,
  portalWeek: (from: string) => ['portal', 'training', 'week', from] as const,
  editorSettings: ['training', 'editor-settings'] as const,
};

export function useMuscleGroups() {
  return useQuery({ queryKey: trainingKeys.muscles, queryFn: () => api<MuscleGroup[]>('/muscle-groups'), staleTime: 10 * 60_000 });
}

/** Biblioteca de ejercicios con búsqueda y páginas. */
export function useExerciseSearch(opts: { q: string; muscle?: string; scope?: 'all' | 'own'; includeInactive?: boolean; limit?: number; enabled?: boolean }) {
  const { q, muscle = '', scope = 'all', includeInactive = false, limit = 30, enabled = true } = opts;
  return useInfiniteQuery({
    queryKey: [...trainingKeys.exerciseSearch(q, muscle, scope, includeInactive), limit],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: String(limit), scope });
      if (q) params.set('q', q);
      if (muscle) params.set('muscle', muscle);
      if (includeInactive) params.set('includeInactive', '1');
      if (pageParam) params.set('cursor', pageParam);
      return api<Page<Exercise>>(`/exercises?${params}`);
    },
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useExercise(id: string | null) {
  return useQuery({ queryKey: trainingKeys.exercise(id ?? ''), queryFn: () => api<Exercise>(`/exercises/${id}`), enabled: !!id });
}

/** «Entrenamientos» (D158): los clientes con su rutina y lo último que hicieron. */
export function useTrainingClients({ q = '', routine, enabled = true }: { q?: string; routine: TrainingClientsQuery['routine']; enabled?: boolean }) {
  return useInfiniteQuery({
    queryKey: [...trainingKeys.clients, { q, routine }],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ routine });
      if (q) params.set('q', q);
      if (pageParam) params.set('cursor', pageParam);
      return api<Page<TrainingClientRow>>(`/training/clients?${params}`);
    },
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useRoutines(clientId: string) {
  return useQuery({ queryKey: trainingKeys.routines(clientId), queryFn: () => api<RoutineSummary[]>(`/clients/${clientId}/routines`) });
}

export function useRoutine(clientId: string, id: string | null) {
  return useQuery({
    queryKey: trainingKeys.routine(clientId, id ?? ''),
    queryFn: () => api<Routine>(`/clients/${clientId}/routines/${id}`),
    enabled: !!id,
  });
}

export function useRoutineTemplates(archived = false) {
  return useQuery({
    queryKey: trainingKeys.templates(archived),
    queryFn: () => api<RoutineSummary[]>(`/routine-templates${archived ? '?archived=1' : ''}`),
  });
}

export function useRoutineTemplate(id: string | null) {
  return useQuery({ queryKey: trainingKeys.template(id ?? ''), queryFn: () => api<Routine>(`/routine-templates/${id}`), enabled: !!id });
}

/** Lo que el cliente registró, para el equipo (solo lectura). */
export function useClientWorkouts(clientId: string) {
  return useInfiniteQuery({
    queryKey: trainingKeys.clientWorkouts(clientId),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<Page<WorkoutLog>>(`/clients/${clientId}/workouts?limit=10${pageParam ? `&cursor=${pageParam}` : ''}`),
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** El entrenamiento del día en el portal. Sin fecha, el de hoy. */
export function usePortalTraining(date: string) {
  return useQuery({
    queryKey: trainingKeys.portalDay(date),
    queryFn: () => api<WorkoutDay>(`/portal/training${date ? `?date=${date}` : ''}`),
    placeholderData: keepPreviousData,
  });
}

/** Lo registrado en una semana (lunes a domingo), para «Mi rutina semanal» (D164). */
export function usePortalTrainingWeek(from: string, to: string) {
  return useQuery({
    queryKey: trainingKeys.portalWeek(from),
    queryFn: () => api<WorkoutWeek>(`/portal/training/week?from=${from}&to=${to}`),
    enabled: !!from,
    placeholderData: keepPreviousData,
  });
}

export function usePortalWorkoutHistory(enabled = true) {
  return useInfiniteQuery({
    queryKey: trainingKeys.portalHistory,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<Page<WorkoutLog>>(`/portal/training/history?limit=10${pageParam ? `&cursor=${pageParam}` : ''}`),
    getNextPageParam: (last) => last.nextCursor,
    enabled,
  });
}

export type WorkoutAction = { kind: 'log'; body: WorkoutLogInput } | { kind: 'remove'; body: WorkoutLogDelete };

/** Registro del portal. La respuesta trae el día completo, que reemplaza al guardado. */
export function useWorkoutActions(key: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: WorkoutAction) =>
      a.kind === 'log'
        ? api<WorkoutDay>('/portal/training/log', { method: 'PUT', body: a.body })
        : api<WorkoutDay>('/portal/training/log/remove', { method: 'POST', body: a.body }),
    onSuccess: (day) => {
      qc.setQueryData(trainingKeys.portalDay(key), day);
      if (key !== day.date) qc.setQueryData(trainingKeys.portalDay(day.date), day);
      qc.invalidateQueries({ queryKey: trainingKeys.portalHistory });
      qc.invalidateQueries({ queryKey: ['portal', 'training', 'week'] });
      // El cumplimiento del día cambia con cada registro.
      qc.invalidateQueries({ queryKey: ['portal', 'adherence'] });
      qc.invalidateQueries({ queryKey: ['portal', 'checklist'] });
    },
  });
}

/** Campos de los ejercicios que ve en el editor quien está trabajando (D162). */
export function useRoutineEditorSettings() {
  return useQuery({
    queryKey: trainingKeys.editorSettings,
    queryFn: () => api<RoutineEditorSettings>('/training/editor-settings'),
    staleTime: 10 * 60_000,
  });
}

/** Se guarda al tocar cada casilla; la pantalla cambia de una y vuelve atrás si falla. */
export function useSaveRoutineEditorSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (exerciseFields: RoutineExerciseField[]) =>
      api<RoutineEditorSettings>('/training/editor-settings', { method: 'PUT', body: { exerciseFields } }),
    onMutate: async (exerciseFields) => {
      await qc.cancelQueries({ queryKey: trainingKeys.editorSettings });
      const before = qc.getQueryData<RoutineEditorSettings>(trainingKeys.editorSettings);
      qc.setQueryData<RoutineEditorSettings>(trainingKeys.editorSettings, { exerciseFields, isDefault: false });
      return { before };
    },
    onError: (_err, _v, ctx) => {
      if (ctx?.before) qc.setQueryData(trainingKeys.editorSettings, ctx.before);
    },
    onSuccess: (data) => qc.setQueryData(trainingKeys.editorSettings, data),
  });
}
