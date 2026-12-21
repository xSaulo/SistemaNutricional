import { type ClientOnboardingRow, type ClientStatus, CLIENT_STATUS_LABELS, ONBOARDING_STEPS, type Page } from '@sn/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Kanban, LayoutList, UserPlus, Users } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { DataPanel, PanelColumns, PanelFooter, PanelToolbar, SearchField } from '@/components/data-panel';
import { EmptyState } from '@/components/empty-state';
import { FilterPills } from '@/components/filter-pills';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Initials } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { useCan } from '@/features/auth/permissions';
import { api } from '@/lib/api';
import { Loading } from '@/components/loading';
import { OnboardingBoard } from '@/features/onboarding/onboarding-board';
import { STEP_LOOK, StepTrack } from '@/features/onboarding/look';
import { cn } from '@/lib/cn';

type StatusFilter = 'current' | 'all' | ClientStatus;
const FILTERS: Array<[StatusFilter, string]> = [
  ['current', 'En seguimiento'],
  ['active', CLIENT_STATUS_LABELS.active],
  ['prospect', CLIENT_STATUS_LABELS.prospect],
  ['paused', CLIENT_STATUS_LABELS.paused],
  ['discharged', CLIENT_STATUS_LABELS.discharged],
  ['archived', CLIENT_STATUS_LABELS.archived],
  ['all', 'Todos'],
];

export function statusTone(status: ClientStatus) {
  return status === 'active' ? 'primary' : status === 'archived' ? 'danger' : status === 'prospect' ? 'accent' : 'neutral';
}

/** Lista de clientes con búsqueda y carga por páginas (cursor). */
export function ClientsListPage() {
  const can = useCan();
  // La búsqueda del encabezado abre esta lista con ?q=.
  const [params, setParams] = useSearchParams();
  const view = params.get('vista') === 'tablero' ? 'board' : 'list';
  const setView = (v: 'list' | 'board') =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (v === 'board') n.set('vista', 'tablero');
        else n.delete('vista');
        return n;
      },
      { replace: true },
    );
  const initial = params.get('q') ?? '';
  const [search, setSearch] = useState(initial);
  const [q, setQ] = useState(initial.trim());
  useEffect(() => {
    setSearch(initial);
    setQ(initial.trim());
  }, [initial]);
  const [status, setStatus] = useState<StatusFilter>('current');

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const list = useInfiniteQuery({
    queryKey: ['clients', 'onboarding', { q, status, view }],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      // El tablero pide más por página para que cada columna se vea completa.
      const params = new URLSearchParams({ status, limit: view === 'board' ? '100' : '25' });
      if (q) params.set('q', q);
      if (pageParam) params.set('cursor', pageParam);
      return api<Page<ClientOnboardingRow>>(`/onboarding/clients?${params}`);
    },
    getNextPageParam: (last) => last.nextCursor,
  });

  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clientes"
        description={can('clients.all') ? 'Todos los clientes de la organización.' : 'Tus clientes y los que atendés en equipo.'}
        actions={
          <>
            <div role="radiogroup" aria-label="Vista" className="inline-flex gap-1 rounded-lg bg-muted p-1">
              {(
                [
                  ['list', 'Lista', LayoutList],
                  ['board', 'Tablero de arranque', Kanban],
                ] as const
              ).map(([v, text, Icon]) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={view === v}
                  onClick={() => setView(v)}
                  className={cn(
                    'inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    view === v ? 'bg-card text-primary shadow-sm ring-1 ring-border' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon aria-hidden className="size-4" />
                  {text}
                </button>
              ))}
            </div>
            {can('clients.write') && (
              <Link to="/app/clientes/nuevo" className={buttonVariants()}>
                <UserPlus aria-hidden className="size-4" />
                Nuevo cliente
              </Link>
            )}
          </>
        }
      />
      <DataPanel label="Lista de clientes">
        <PanelToolbar>
          <SearchField value={search} onChange={setSearch} placeholder="Buscar por nombre, número o correo" label="Buscar clientes" />
          <FilterPills options={FILTERS} value={status} onChange={setStatus} label="Estado" />
        </PanelToolbar>
        {list.error && <Alert className="m-4">{list.error.message}</Alert>}
        {list.isPending ? (
          <Loading className="p-5" />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Users}
            title={q ? 'Nadie coincide con la búsqueda' : 'Todavía no hay clientes aquí'}
            description={q ? 'Probá con otro nombre, número o correo.' : 'Cambiá el filtro de estado o agregá un cliente nuevo.'}
            className="rounded-none border-0"
          />
        ) : view === 'board' ? (
          <>
            <OnboardingBoard rows={rows} />
            {list.hasNextPage && (
              <PanelFooter>
                <span>{rows.length} clientes mostrados</span>
                <Button variant="outline" size="sm" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
                  {list.isFetchingNextPage ? 'Cargando…' : 'Cargar más'}
                </Button>
              </PanelFooter>
            )}
          </>
        ) : (
          <>
            <PanelColumns cols="grid-cols-[minmax(0,2fr)_minmax(0,1.6fr)_minmax(0,1.6fr)_8rem]">
              <span>Cliente</span>
              <span>Contacto</span>
              <span>Arranque del plan</span>
              <span>Estado</span>
            </PanelColumns>
            <ul className="divide-y">
              {rows.map(({ client: c, onboarding }) => (
                <li key={c.id}>
                  <Link
                    to={`/app/clientes/${c.id}`}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 py-3.5 transition-colors hover:bg-secondary/40 md:grid-cols-[minmax(0,2fr)_minmax(0,1.6fr)_minmax(0,1.6fr)_8rem] md:gap-4"
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <Initials name={`${c.firstName} ${c.lastName}`} />
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">
                          {c.firstName} {c.lastName}
                        </span>
                        <span className="block truncate text-sm text-muted-foreground">N.º {c.code}</span>
                      </span>
                    </span>
                    <span className="hidden min-w-0 text-sm text-muted-foreground md:block">
                      <span className="block truncate">{c.email ?? 'Sin correo'}</span>
                      {c.phone && <span className="block truncate">{c.phone}</span>}
                    </span>
                    <ProgressCell onboarding={onboarding} status={c.status} />
                    <span>
                      <Badge tone={statusTone(c.status)}>{CLIENT_STATUS_LABELS[c.status]}</Badge>
                    </span>
                  </Link>
                </li>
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
        )}
      </DataPanel>
    </div>
  );
}

/** Celda «Arranque del plan» de la lista: tramos de avance y el paso que sigue. */
function ProgressCell({ onboarding, status }: { onboarding: ClientOnboardingRow['onboarding']; status: ClientStatus }) {
  if (status === 'archived' || status === 'discharged') return <span className="hidden md:block" />;
  const next = onboarding.next && !onboarding.complete ? onboarding.next : null;
  const Icon = next ? STEP_LOOK[next].icon : null;
  return (
    <span className="order-last col-span-2 min-w-0 md:order-none md:col-span-1">
      <StepTrack states={onboarding.steps.filter((s) => !s.optional).map((s) => s.state)} className="max-w-48" />
      <span className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
        {next && Icon ? (
          <>
            <Icon aria-hidden className="size-3.5 shrink-0 text-primary" />
            <span className="truncate">
              Sigue: <span className="font-medium text-foreground">{ONBOARDING_STEPS[next].title}</span>
            </span>
          </>
        ) : (
          <span className="font-medium text-primary">Plan en marcha</span>
        )}
      </span>
    </span>
  );
}
