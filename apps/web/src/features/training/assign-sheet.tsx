import { ROUTINE_ASSIGN_MAX_CLIENTS, type RoutineAssignResult, type TrainingClientRow } from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, ClipboardList, Dumbbell, Send, Users } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link } from 'react-router';
import { SearchField } from '@/components/data-panel';
import { EmptyState } from '@/components/empty-state';
import { celebrate } from '@/components/form/celebrate';
import { FormSheet } from '@/components/form/form-sheet';
import { Loading } from '@/components/loading';
import { Alert } from '@/components/ui/alert';
import { Initials } from '@/components/ui/avatar';
import { Button, buttonVariants } from '@/components/ui/button';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDebounced } from '@/lib/use-debounced';
import { trainingKeys, useRoutineTemplate, useRoutineTemplates, useTrainingClients } from './queries';
import { sessionDays } from './routine-view';

const nameOf = (r: TrainingClientRow) => `${r.client.firstName} ${r.client.lastName}`;

/**
 * Asignar entrenamiento (D158): se elige una rutina base y uno o varios
 * clientes; a cada uno le queda su copia vigente de una vez.
 */
export function AssignSheet({ clients = [], templateId = null, onClose }: { clients?: TrainingClientRow[]; templateId?: string | null; onClose: () => void }) {
  const qc = useQueryClient();
  const templates = useRoutineTemplates();
  const [template, setTemplate] = useState<string | null>(templateId);
  const [picked, setPicked] = useState<ReadonlyMap<string, TrainingClientRow>>(() => new Map(clients.map((r) => [r.client.id, r])));
  const [search, setSearch] = useState('');
  const list = useTrainingClients({ q: useDebounced(search.trim(), 300), routine: 'all' });
  const detail = useRoutineTemplate(template);

  // Quien ya venía elegido va primero aunque no salga en la página de la lista.
  const found = list.data?.pages.flatMap((p) => p.items) ?? [];
  const rows = search.trim() ? found : [...clients, ...found.filter((r) => !clients.some((c) => c.client.id === r.client.id))];
  const replaced = [...picked.values()].filter((r) => r.active);
  const full = picked.size >= ROUTINE_ASSIGN_MAX_CLIENTS;

  const assign = useMutation({
    mutationFn: () => api<RoutineAssignResult>('/training/assignments', { method: 'POST', body: { templateId: template, clientIds: [...picked.keys()] } }),
    onSuccess: ({ assigned }) => {
      qc.invalidateQueries({ queryKey: trainingKeys.clients });
      qc.invalidateQueries({ queryKey: ['clients'] });
      for (const id of picked.keys()) qc.invalidateQueries({ queryKey: ['client', id] });
      const only = assigned === 1 ? [...picked.values()][0] : undefined;
      celebrate({
        title: 'Entrenamiento asignado',
        description: only ? `${only.client.firstName} ya tiene su rutina.` : `${assigned} clientes ya tienen su rutina.`,
        big: true,
      });
      onClose();
    },
  });

  const toggle = (r: TrainingClientRow) =>
    setPicked((prev) => {
      const next = new Map(prev);
      if (!next.delete(r.client.id)) next.set(r.client.id, r);
      return next;
    });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (template && picked.size && !assign.isPending) assign.mutate();
  };

  return (
    <FormSheet
      onClose={onClose}
      onSubmit={submit}
      icon={Dumbbell}
      eyebrow="Entrenamiento"
      title="Asignar entrenamiento"
      description="A cada cliente le queda su propia copia, que después podés ajustar desde su ficha."
      progress={((template ? 1 : 0) + (picked.size ? 1 : 0)) / 2}
      pending={assign.isPending}
      error={assign.error?.message}
      submitLabel={picked.size > 1 ? `Asignar a ${picked.size}` : 'Asignar'}
      submitDisabled={!template || picked.size === 0}
      submitIcon={Send}
      wide
    >
      <fieldset className="space-y-3">
        <legend className="mb-3 flex items-center gap-2 font-semibold">
          <ClipboardList aria-hidden className="size-4 text-primary" />
          Rutina
        </legend>
        {templates.isPending && <Loading />}
        {templates.error && <Alert>{templates.error.message}</Alert>}
        {templates.data?.length === 0 && (
          <EmptyState
            icon={ClipboardList}
            title="Todavía no hay rutinas base"
            description="Armá una en «Rutinas» y después la asignás a quien querás."
            action={
              <Link to="/app/rutinas" className={buttonVariants({ variant: 'outline' })}>
                Ir a Rutinas
              </Link>
            }
          />
        )}
        <div className="grid max-h-72 gap-2 overflow-y-auto p-0.5 sm:grid-cols-2">
          {templates.data?.map((t) => {
            const empty = t.sessionCount === 0;
            return (
              <label
                key={t.id}
                className={cn(
                  'flex items-center gap-3 rounded-xl border p-3 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                  empty ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:border-primary/40',
                  template === t.id && 'border-primary bg-secondary',
                )}
              >
                <input type="radio" name="template" className="sr-only" checked={template === t.id} disabled={empty} onChange={() => setTemplate(t.id)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{t.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {empty ? 'Sin sesiones todavía' : t.sessionCount === 1 ? '1 sesión' : `${t.sessionCount} sesiones`}
                    {t.goal && ` · ${t.goal}`}
                  </span>
                </span>
                <Mark on={template === t.id} round />
              </label>
            );
          })}
        </div>
        {template && detail.data && (
          <ul aria-label="Sesiones de la rutina" className="space-y-1 rounded-xl bg-muted/70 px-4 py-3 text-sm">
            {detail.data.sessions.map((s) => (
              <li key={s.id} className="flex flex-wrap justify-between gap-x-3">
                <span className="font-medium">{s.name}</span>
                <span className="text-muted-foreground">
                  {sessionDays(s.daysOfWeek)} · {s.exercises.length === 1 ? '1 ejercicio' : `${s.exercises.length} ejercicios`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-3 flex items-center gap-2 font-semibold">
          <Users aria-hidden className="size-4 text-primary" />
          Clientes
          {picked.size > 0 && (
            <span className="font-normal text-muted-foreground">
              · {picked.size} {picked.size === 1 ? 'elegido' : 'elegidos'}
            </span>
          )}
        </legend>
        <SearchField value={search} onChange={setSearch} placeholder="Buscar cliente" label="Buscar cliente" className="sm:min-w-0" />
        {list.error && <Alert>{list.error.message}</Alert>}
        {list.isPending ? (
          <Loading />
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {search.trim() ? 'Nadie coincide con la búsqueda.' : 'Todavía no atendés a ningún cliente. Te agregan desde la ficha, en «Equipo de atención».'}
          </p>
        ) : (
          <ul className="max-h-80 divide-y overflow-y-auto rounded-xl border">
            {rows.map((r) => {
              const on = picked.has(r.client.id);
              return (
                <li key={r.client.id}>
                  <label
                    className={cn(
                      'flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm transition-colors hover:bg-secondary/50 has-[:focus-visible]:bg-secondary',
                      on && 'bg-secondary',
                    )}
                  >
                    <input type="checkbox" className="sr-only" checked={on} disabled={!on && full} onChange={() => toggle(r)} />
                    <Initials name={nameOf(r)} className="size-9 text-xs" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{nameOf(r)}</span>
                      <span className="block truncate text-xs text-muted-foreground">{r.active ? `Tiene «${r.active.name}»` : 'Sin rutina'}</span>
                    </span>
                    <Mark on={on} />
                  </label>
                </li>
              );
            })}
            {list.hasNextPage && (
              <li className="p-2 text-center">
                <Button type="button" variant="ghost" size="sm" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
                  {list.isFetchingNextPage ? 'Cargando…' : 'Cargar más'}
                </Button>
              </li>
            )}
          </ul>
        )}
        {full && <p className="text-sm text-muted-foreground">Se asigna a {ROUTINE_ASSIGN_MAX_CLIENTS} clientes como máximo por vez.</p>}
        {replaced.length > 0 && (
          <Alert tone="info">
            {replaced.length === 1
              ? `${nameOf(replaced[0]!)} ya tiene una rutina: la nueva la reemplaza desde hoy y la anterior queda en su historial.`
              : `${replaced.length} clientes ya tienen una rutina: la nueva la reemplaza desde hoy y la anterior queda en su historial.`}
          </Alert>
        )}
      </fieldset>
    </FormSheet>
  );
}

function Mark({ on, round }: { on: boolean; round?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid size-5 shrink-0 place-items-center border-2 transition-colors',
        round ? 'rounded-full' : 'rounded-md',
        on ? 'border-primary bg-primary text-primary-foreground' : 'border-input',
      )}
    >
      {on && <Check className="size-3.5" strokeWidth={3} />}
    </span>
  );
}
