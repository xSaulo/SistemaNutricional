import type { Routine, TrainingClientRow } from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, ClipboardList, Dumbbell, PencilRuler, User, Users } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useNavigate } from 'react-router';
import { SearchField } from '@/components/data-panel';
import { ChoiceTiles } from '@/components/form/choices';
import { FormSheet } from '@/components/form/form-sheet';
import { FormField } from '@/components/form-field';
import { Loading } from '@/components/loading';
import { Alert } from '@/components/ui/alert';
import { Initials } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDebounced } from '@/lib/use-debounced';
import { trainingKeys, useRoutineTemplates, useTrainingClients } from './queries';

type Kind = 'client' | 'template';

const nameOf = (r: TrainingClientRow) => `${r.client.firstName} ${r.client.lastName}`;

/** Dirección del editor de la rutina de un cliente (D173). */
export const clientRoutineEditPath = (clientId: string, routineId: string) =>
  `/app/clientes/${clientId}?seccion=entrenamiento&editar=${routineId}`;

/**
 * Nueva rutina (D173): el entrenador arma desde «Entrenamientos» la rutina de
 * un cliente o una rutina base para varios, en blanco o a partir de una
 * plantilla, y sigue directo al editor. Queda como borrador hasta publicarla.
 */
export function NewRoutineSheet({ client = null, onClose }: { client?: TrainingClientRow | null; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const templates = useRoutineTemplates();
  const [kind, setKind] = useState<Kind>('client');
  const [picked, setPicked] = useState<TrainingClientRow | null>(client);
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [from, setFrom] = useState('');
  const list = useTrainingClients({ q: useDebounced(search.trim(), 300), routine: 'all', enabled: kind === 'client' });
  const found = list.data?.pages.flatMap((p) => p.items) ?? [];
  const rows = search.trim() || !client ? found : [client, ...found.filter((r) => r.client.id !== client.client.id)];
  const usable = (templates.data ?? []).filter((t) => t.sessionCount > 0);

  const create = useMutation({
    mutationFn: () => {
      const body = { name: name.trim() || null, fromId: from || null };
      return kind === 'client'
        ? api<Routine>(`/clients/${picked!.client.id}/routines`, { method: 'POST', body })
        : api<Routine>('/routine-templates', { method: 'POST', body });
    },
    onSuccess: (r) => {
      if (r.clientId) {
        qc.setQueryData(trainingKeys.routine(r.clientId, r.id), r);
        qc.invalidateQueries({ queryKey: trainingKeys.routines(r.clientId) });
        qc.invalidateQueries({ queryKey: trainingKeys.clients });
        navigate(clientRoutineEditPath(r.clientId, r.id));
      } else {
        qc.setQueryData(trainingKeys.template(r.id), r);
        qc.invalidateQueries({ queryKey: ['routine-templates'] });
        navigate(`/app/rutinas?editar=${r.id}`);
      }
    },
  });

  const ready = kind === 'template' || !!picked;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready && !create.isPending) create.mutate();
  };
  const choose = (r: TrainingClientRow) => {
    setPicked(r);
    // Copiar la rutina vigente de otro cliente no se puede: se vuelve a empezar en blanco.
    if (from && !usable.some((t) => t.id === from)) setFrom('');
  };

  return (
    <FormSheet
      onClose={onClose}
      onSubmit={submit}
      icon={PencilRuler}
      eyebrow="Entrenamiento"
      title="Nueva rutina"
      description="Se crea como borrador y seguís en el editor. El cliente la ve cuando la publiqués."
      progress={ready ? 1 : 0.5}
      pending={create.isPending}
      error={create.error?.message}
      submitLabel="Crear y armar"
      submitDisabled={!ready}
      submitIcon={ArrowRight}
      wide
    >
      <fieldset className="space-y-3">
        <legend className="mb-3 flex items-center gap-2 font-semibold">
          <Dumbbell aria-hidden className="size-4 text-primary" />
          ¿Para quién es?
        </legend>
        <ChoiceTiles<Kind>
          name="routine-kind"
          columns="sm:grid-cols-2"
          value={kind}
          onChange={(v) => {
            setKind(v);
            setFrom('');
          }}
          options={[
            { value: 'client', label: 'Para un cliente', description: 'Su propia rutina, a su medida', icon: User, tone: 'bg-secondary text-primary' },
            { value: 'template', label: 'Rutina base', description: 'Una plantilla para asignar a varios', icon: ClipboardList, tone: 'bg-info-soft text-info-soft-foreground' },
          ]}
        />
      </fieldset>

      {kind === 'client' && (
        <fieldset className="space-y-3">
          <legend className="mb-3 flex items-center gap-2 font-semibold">
            <Users aria-hidden className="size-4 text-primary" />
            Cliente
            {picked && <span className="truncate font-normal text-muted-foreground">· {nameOf(picked)}</span>}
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
            <ul className="max-h-72 divide-y overflow-y-auto rounded-xl border">
              {rows.map((r) => {
                const on = picked?.client.id === r.client.id;
                return (
                  <li key={r.client.id}>
                    <label
                      className={cn(
                        'flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm transition-colors hover:bg-secondary/50 has-[:focus-visible]:bg-secondary',
                        on && 'bg-secondary',
                      )}
                    >
                      <input type="radio" name="routine-client" className="sr-only" checked={on} onChange={() => choose(r)} />
                      <Initials name={nameOf(r)} className="size-9 text-xs" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{nameOf(r)}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {r.draft ? `Borrador sin publicar: ${r.draft.name}` : r.active ? `Tiene «${r.active.name}»` : 'Sin rutina'}
                        </span>
                      </span>
                      <span
                        aria-hidden
                        className={cn(
                          'grid size-5 shrink-0 place-items-center rounded-full border-2 transition-colors',
                          on ? 'border-primary bg-primary text-primary-foreground' : 'border-input',
                        )}
                      >
                        {on && <Check className="size-3.5" strokeWidth={3} />}
                      </span>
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
        </fieldset>
      )}

      <fieldset className="space-y-4">
        <legend className="mb-3 flex items-center gap-2 font-semibold">
          <PencilRuler aria-hidden className="size-4 text-primary" />
          Cómo empieza
        </legend>
        <FormField id="new-routine-from" label="Punto de partida" hint="Lo que copiés lo podés cambiar todo en el editor.">
          <Select id="new-routine-from" value={from} onChange={(e) => setFrom(e.target.value)}>
            <option value="">En blanco</option>
            {kind === 'client' && picked?.active && <option value={picked.active.id}>Copiar su rutina vigente: {picked.active.name}</option>}
            {usable.length > 0 && (
              <optgroup label="Rutinas base">
                {usable.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </optgroup>
            )}
          </Select>
        </FormField>
        <FormField id="new-routine-name" label="Nombre (opcional)" hint={
            from
              ? 'Si lo dejás vacío, lleva el nombre de la que copiás.'
              : `Si lo dejás vacío, se llama «${kind === 'client' ? 'Rutina de entrenamiento' : 'Plantilla de rutina'}».`
          }>
          <Input id="new-routine-name" value={name} maxLength={120} placeholder="Ej.: Fuerza 3 días" onChange={(e) => setName(e.target.value)} />
        </FormField>
      </fieldset>
    </FormSheet>
  );
}
