import { MessageCircle, MessagesSquare } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { EmptyState } from '@/components/empty-state';
import { FilterPills } from '@/components/filter-pills';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Initials } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { ClientChat } from '@/features/messaging/client-chat';
import { useConversations } from '@/features/messaging/queries';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { Loading } from '@/components/loading';

const SCOPES = [
  ['mine', 'Mis clientes'],
  ['all', 'Todos los que veo'],
] as const;

/** Mensajes: los chats de los clientes, el más reciente primero, y el chat abierto al lado. */
export function MessagesPage() {
  const [params, setParams] = useSearchParams();
  const mine = params.get('todos') !== '1';
  const selected = params.get('cliente');
  const list = useConversations(mine);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const unread = items.filter((c) => c.unread).length;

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
    <div className="space-y-6">
      <PageHeader title="Mensajes" description="Los chats con tus clientes. Para escribirle a alguien por primera vez, abrí su ficha y entrá a «Mensajes»." />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <section className={cn('space-y-3 rounded-xl border bg-card p-3 shadow-sm', selected && 'hidden lg:block')} aria-label="Chats">
          <div className="flex items-center justify-between gap-2 px-2 pt-1">
            <h2 className="font-display text-lg font-bold">Chats</h2>
            {unread > 0 && (
              <span className="rounded-full bg-attention px-2.5 py-0.5 text-xs font-bold text-attention-foreground">
                {unread} sin leer
              </span>
            )}
          </div>
          <FilterPills options={SCOPES} value={mine ? 'mine' : 'all'} onChange={(v) => set({ todos: v === 'all' })} label="Qué chats ver" />
          {list.isPending ? (
            <Loading className="px-2" />
          ) : list.error ? (
            <Alert>{list.error.message}</Alert>
          ) : items.length === 0 ? (
            <EmptyState icon={MessagesSquare} title={mine ? 'Sin chats de tus clientes' : 'Sin chats todavía'}
              description={mine ? 'Revisá «Todos los que veo» para ver los chats del resto del equipo.' : 'Cuando tus clientes te escriban desde el portal, sus chats aparecen aquí.'} className="border-0 bg-transparent" />
          ) : (
            <ul className="space-y-1">
              {items.map((c) => (
                <li key={c.clientId}>
                  <button
                    type="button"
                    onClick={() => set({ cliente: c.clientId })}
                    aria-current={selected === c.clientId ? 'true' : undefined}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-2xl p-3 text-left transition-colors hover:bg-muted',
                      selected === c.clientId && 'bg-secondary hover:bg-secondary',
                    )}
                  >
                    <Initials name={c.clientName} className={cn('size-11', c.unread && 'bg-primary text-primary-foreground')} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className={cn('truncate', c.unread ? 'font-bold' : 'font-semibold')}>{c.clientName}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">{formatDateTime(c.lastMessageAt)}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <p className={cn('flex-1 truncate text-sm', c.unread ? 'text-foreground' : 'text-muted-foreground')}>
                          {c.lastFromClient ? '' : 'Equipo: '}
                          {c.preview}
                        </p>
                        {c.unread && <span className="size-2.5 shrink-0 rounded-full bg-attention" aria-label="Sin leer" />}
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {list.hasNextPage && (
            <Button variant="ghost" size="sm" className="w-full" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
              {list.isFetchingNextPage ? 'Cargando…' : 'Ver más'}
            </Button>
          )}
        </section>
        <div className={cn(!selected && 'hidden lg:block')}>
          {selected ? (
            <ClientChat key={selected} clientId={selected} withHeader onBack={() => set({ cliente: null })} />
          ) : (
            <EmptyState icon={MessageCircle} title="Elegí un chat" description="Abrí una conversación de la lista para leerla y contestar." className="h-full justify-center" />
          )}
        </div>
      </div>
    </div>
  );
}
