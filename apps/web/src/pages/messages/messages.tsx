import { Link, useSearchParams } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ClientChat } from '@/features/messaging/client-chat';
import { useConversations } from '@/features/messaging/queries';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';

/** Mensajes: los chats de los clientes, el más reciente primero, y el chat abierto al lado. */
export function MessagesPage() {
  const [params, setParams] = useSearchParams();
  const mine = params.get('todos') !== '1';
  const selected = params.get('cliente');
  const list = useConversations(mine);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  const set = (next: { cliente?: string | null; todos?: boolean }) => {
    const p = new URLSearchParams(params);
    if (next.cliente !== undefined) {
      if (next.cliente) p.set('cliente', next.cliente);
      else p.delete('cliente');
    }
    if (next.todos !== undefined) {
      if (next.todos) p.set('todos', '1');
      else p.delete('todos');
    }
    setParams(p, { replace: true });
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Mensajes" description="Los chats con tus clientes. Para escribirle a alguien por primera vez, abrí su ficha y entrá a «Mensajes»." />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,20rem)_1fr]">
        <div className={cn('space-y-2', selected && 'hidden lg:block')}>
          <div className="flex gap-1" role="group" aria-label="Qué chats ver">
            <Button size="sm" variant={mine ? 'default' : 'ghost'} aria-pressed={mine} onClick={() => set({ todos: false })}>
              Mis clientes
            </Button>
            <Button size="sm" variant={mine ? 'ghost' : 'default'} aria-pressed={!mine} onClick={() => set({ todos: true })}>
              Todos los que veo
            </Button>
          </div>
          {list.isPending ? (
            <p className="text-sm text-muted-foreground">Cargando…</p>
          ) : list.error ? (
            <Alert>{list.error.message}</Alert>
          ) : items.length === 0 ? (
            <p className="text-sm text-muted-foreground">Todavía no hay mensajes.</p>
          ) : (
            <ul className="space-y-1">
              {items.map((c) => (
                <li key={c.clientId}>
                  <button
                    type="button"
                    onClick={() => set({ cliente: c.clientId })}
                    className={cn(
                      'w-full rounded-lg border bg-card p-3 text-left hover:border-primary',
                      selected === c.clientId && 'border-primary',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={cn('truncate', c.unread && 'font-semibold')}>{c.clientName}</span>
                      {c.unread && <Badge tone="primary">Nuevo</Badge>}
                    </div>
                    <p className="truncate text-sm text-muted-foreground">
                      {c.lastFromClient ? '' : 'Equipo: '}
                      {c.preview}
                    </p>
                    <p className="text-xs text-muted-foreground">{formatDateTime(c.lastMessageAt)}</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {list.hasNextPage && (
            <Button variant="ghost" size="sm" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
              {list.isFetchingNextPage ? 'Cargando…' : 'Ver más'}
            </Button>
          )}
        </div>
        <div className={cn(!selected && 'hidden lg:block')}>
          {selected ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Button variant="ghost" size="sm" className="lg:hidden" onClick={() => set({ cliente: null })}>
                  ← Chats
                </Button>
                <Link to={`/app/clientes/${selected}`} className="text-sm text-primary hover:underline">
                  Ver ficha
                </Link>
              </div>
              <ClientChat clientId={selected} />
            </div>
          ) : (
            <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">Elegí un chat.</p>
          )}
        </div>
      </div>
    </div>
  );
}
