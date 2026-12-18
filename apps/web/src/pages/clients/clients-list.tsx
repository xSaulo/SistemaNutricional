import { type ClientStatus, type ClientSummary, CLIENT_STATUS_LABELS, type Page } from '@sn/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Search, UserPlus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Initials } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useCan } from '@/features/auth/permissions';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Loading } from '@/components/loading';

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
  const [params] = useSearchParams();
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
    queryKey: ['clients', { q, status }],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ status, limit: '25' });
      if (q) params.set('q', q);
      if (pageParam) params.set('cursor', pageParam);
      return api<Page<ClientSummary>>(`/clients?${params}`);
    },
    getNextPageParam: (last) => last.nextCursor,
  });

  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clientes"
        description={can('clients.all') ? 'Todos los clientes de la organización.' : 'Tus clientes y los que atendés en equipo.'}
        actions={
          can('clients.write') && (
            <Link to="/app/clientes/nuevo" className={buttonVariants()}>
              <UserPlus aria-hidden className="size-4" />
              Nuevo cliente
            </Link>
          )
        }
      />
      <div className="space-y-3">
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Buscar por nombre, número o correo"
            aria-label="Buscar clientes"
            className="h-12 rounded-2xl pl-11"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div role="radiogroup" aria-label="Estado" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {FILTERS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={status === value}
              onClick={() => setStatus(value)}
              className={cn(
                'min-h-10 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                status === value ? 'border-primary/30 bg-secondary text-secondary-foreground' : 'bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {list.error && <Alert>{list.error.message}</Alert>}
      {list.isPending ? (
        <Loading />
      ) : items.length === 0 ? (
        <Card className="p-10 text-center text-muted-foreground">{q ? 'No hay clientes que coincidan con la búsqueda.' : 'Todavía no hay clientes aquí.'}</Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,2fr)_8rem] gap-4 border-b bg-muted/50 px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground md:grid">
            <span>Cliente</span>
            <span>Contacto</span>
            <span>Estado</span>
          </div>
          <ul className="divide-y">
            {items.map((c) => (
              <li key={c.id}>
                <Link
                  to={`/app/clientes/${c.id}`}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 py-3.5 transition-colors hover:bg-secondary/40 md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_8rem] md:gap-4"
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
                  <span>
                    <Badge tone={statusTone(c.status)}>{CLIENT_STATUS_LABELS[c.status]}</Badge>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {list.hasNextPage && (
        <div className="text-center">
          <Button variant="outline" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
            {list.isFetchingNextPage ? 'Cargando…' : 'Cargar más'}
          </Button>
        </div>
      )}
    </div>
  );
}
