import { type ClientStatus, type ClientSummary, CLIENT_STATUS_LABELS, type Page } from '@sn/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Initials } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useCan } from '@/features/auth/permissions';
import { api } from '@/lib/api';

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
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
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
              Nuevo cliente
            </Link>
          )
        }
      />
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          type="search"
          placeholder="Buscar por nombre, número o correo"
          aria-label="Buscar clientes"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select aria-label="Estado" className="sm:w-56" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>
          {FILTERS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </div>

      {list.error && <Alert>{list.error.message}</Alert>}
      {list.isPending ? (
        <p className="text-muted-foreground">Cargando…</p>
      ) : items.length === 0 ? (
        <Card className="p-6 text-center text-muted-foreground">{q ? 'No hay clientes que coincidan con la búsqueda.' : 'Todavía no hay clientes aquí.'}</Card>
      ) : (
        <Card className="divide-y">
          {items.map((c) => (
            <Link key={c.id} to={`/app/clientes/${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted">
              <Initials name={`${c.firstName} ${c.lastName}`} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">
                  {c.lastName}, {c.firstName}
                </p>
                <p className="truncate text-sm text-muted-foreground">
                  N.º {c.code}
                  {c.email ? ` · ${c.email}` : ''}
                  {c.phone ? ` · ${c.phone}` : ''}
                </p>
              </div>
              <Badge tone={statusTone(c.status)}>{CLIENT_STATUS_LABELS[c.status]}</Badge>
            </Link>
          ))}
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
