import type { TrainingClientRow, TrainingClientsQuery } from '@sn/shared';
import { Dumbbell, PencilRuler, Send } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { DataPanel, PanelColumns, PanelFooter, PanelToolbar, SearchField } from '@/components/data-panel';
import { EmptyState } from '@/components/empty-state';
import { FilterPills } from '@/components/filter-pills';
import { Loading } from '@/components/loading';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Initials } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { useCan } from '@/features/auth/permissions';
import { AssignSheet } from '@/features/training/assign-sheet';
import { clientRoutineEditPath, NewRoutineSheet } from '@/features/training/new-routine-sheet';
import { useTrainingClients } from '@/features/training/queries';
import { formatDate } from '@/lib/format';
import { useDebounced } from '@/lib/use-debounced';

const FILTERS: Array<[TrainingClientsQuery['routine'], string]> = [
  ['all', 'Todos'],
  ['without', 'Sin rutina'],
  ['with', 'Con rutina'],
];

const COLS = 'md:grid-cols-[minmax(0,1.6fr)_minmax(0,1.6fr)_minmax(0,1.3fr)_auto]';

/** «Entrenamientos» (D158): qué rutina tiene cada cliente, lo último que hizo, y crearle o asignarle una (D174). */
export function TrainingClientsPage() {
  const can = useCan();
  const writable = can('training.routines.write');
  const [search, setSearch] = useState('');
  const [routine, setRoutine] = useState<TrainingClientsQuery['routine']>('all');
  const [assigning, setAssigning] = useState<TrainingClientRow[] | null>(null);
  // undefined = cerrada; null = sin cliente elegido.
  const [creating, setCreating] = useState<TrainingClientRow | null | undefined>(undefined);
  const q = useDebounced(search.trim(), 300);
  const list = useTrainingClients({ q, routine });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Entrenamientos"
        description="Qué rutina tiene cada cliente y qué fue lo último que hizo."
        actions={
          writable && (
            <>
              <Button variant="outline" onClick={() => setAssigning([])}>
                <Send aria-hidden className="size-4" />
                Asignar entrenamiento
              </Button>
              <Button onClick={() => setCreating(null)}>
                <PencilRuler aria-hidden className="size-4" />
                Nueva rutina
              </Button>
            </>
          )
        }
      />
      <DataPanel label="Entrenamiento de los clientes">
        <PanelToolbar>
          <SearchField value={search} onChange={setSearch} placeholder="Buscar por nombre, número o correo" label="Buscar clientes" />
          <FilterPills options={FILTERS} value={routine} onChange={setRoutine} label="Rutina" />
        </PanelToolbar>
        {list.error && <Alert className="m-4">{list.error.message}</Alert>}
        {list.isPending ? (
          <Loading className="p-5" />
        ) : list.data && rows.length === 0 ? (
          <EmptyState
            icon={Dumbbell}
            title={q ? 'Nadie coincide con la búsqueda' : routine === 'without' ? 'Todos tienen su rutina' : 'Todavía no hay clientes aquí'}
            description={
              q
                ? 'Probá con otro nombre, número o correo.'
                : routine === 'without'
                  ? undefined
                  : routine === 'with'
                    ? 'Asigná un entrenamiento y aparece en esta lista.'
                    : 'Salen los clientes que atendés. Te agregan desde la ficha del cliente, en «Equipo de atención».'
            }
            className="rounded-none border-0"
          />
        ) : (
          rows.length > 0 && (
            <>
              <PanelColumns cols={COLS}>
                <span>Cliente</span>
                <span>Rutina</span>
                <span>Último entrenamiento</span>
                <span className="sr-only">Acción</span>
              </PanelColumns>
              <ul className="divide-y">
                {rows.map((r) => (
                  <Row
                    key={r.client.id}
                    row={r}
                    onAssign={writable ? () => setAssigning([r]) : undefined}
                    onCreate={writable ? () => setCreating(r) : undefined}
                  />
                ))}
              </ul>
              <PanelFooter>
                <span>
                  {rows.length === 1 ? '1 cliente' : `${rows.length} clientes`}
                  {list.hasNextPage ? ' mostrados' : ''}
                </span>
                {list.hasNextPage && (
                  <Button variant="outline" size="sm" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
                    {list.isFetchingNextPage ? 'Cargando…' : 'Cargar más'}
                  </Button>
                )}
              </PanelFooter>
            </>
          )
        )}
      </DataPanel>
      {assigning && <AssignSheet clients={assigning} onClose={() => setAssigning(null)} />}
      {creating !== undefined && <NewRoutineSheet client={creating} onClose={() => setCreating(undefined)} />}
    </div>
  );
}

function Row({
  row: { client: c, active, draft, lastWorkout },
  onAssign,
  onCreate,
}: {
  row: TrainingClientRow;
  onAssign?: () => void;
  onCreate?: () => void;
}) {
  const name = `${c.firstName} ${c.lastName}`;
  return (
    <li className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-5 py-3.5 transition-colors hover:bg-secondary/40 md:gap-4 ${COLS}`}>
      <Link to={`/app/clientes/${c.id}?seccion=entrenamiento`} className="flex min-w-0 items-center gap-3 hover:text-primary">
        <Initials name={name} />
        <span className="min-w-0">
          <span className="block truncate font-semibold">{name}</span>
          <span className="block truncate text-sm text-muted-foreground">N.º {c.code}</span>
        </span>
      </Link>
      <span className="order-3 col-span-2 min-w-0 text-sm md:order-none md:col-span-1">
        {active ? (
          <>
            <span className="block truncate font-medium">{active.name}</span>
            <span className="block truncate text-muted-foreground">
              {active.validTo ? `Hasta el ${formatDate(active.validTo)}` : active.validFrom ? `Desde el ${formatDate(active.validFrom)}` : 'Vigente'}
            </span>
          </>
        ) : (
          <Badge tone="warning">Sin rutina</Badge>
        )}
        {draft && <span className="mt-1 block truncate text-xs text-muted-foreground">Borrador sin publicar: {draft.name}</span>}
      </span>
      <span className="order-4 col-span-2 min-w-0 text-sm text-muted-foreground md:order-none md:col-span-1">
        {lastWorkout ? (
          <>
            <span className="block truncate text-foreground">{lastWorkout.sessionName}</span>
            <span className="block truncate">{formatDate(lastWorkout.performedOn)}</span>
          </>
        ) : (
          'Sin entrenamientos registrados'
        )}
      </span>
      {onAssign && onCreate ? (
        <span className="order-5 col-span-2 flex flex-wrap gap-1.5 md:order-none md:col-span-1 md:justify-end md:justify-self-end">
          {draft ? (
            <Link to={clientRoutineEditPath(c.id, draft.id)} className={buttonVariants({ size: 'sm', variant: 'ghost' })} aria-label={`Seguir el borrador de ${name}`}>
              Seguir borrador
            </Link>
          ) : (
            <Button size="sm" variant="ghost" aria-label={`Crear rutina para ${name}`} onClick={onCreate}>
              Crear
            </Button>
          )}
          <Button size="sm" variant="outline" aria-label={`${active ? 'Cambiar la rutina de' : 'Asignar rutina a'} ${name}`} onClick={onAssign}>
            {active ? 'Cambiar' : 'Asignar'}
          </Button>
        </span>
      ) : (
        <span />
      )}
    </li>
  );
}
