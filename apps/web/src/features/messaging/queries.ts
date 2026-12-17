import { ChatMessage, ConversationSummary, MESSAGE_RULES, MessagePage, Page, UnreadMessages } from '@sn/shared';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';

export type ChatOwner = { kind: 'portal' } | { kind: 'client'; clientId: string };

const base = (owner: ChatOwner) => (owner.kind === 'portal' ? '/portal/messages' : `/clients/${owner.clientId}/messages`);

export const messagingKeys = {
  unread: (portal: boolean) => ['messages', 'unread', portal ? 'portal' : 'team'] as const,
  conversations: (mine: boolean) => ['messages', 'conversations', mine] as const,
};

/** Chats sin leer (equipo) o mensajes sin leer (portal), para el número del menú. */
export function useUnreadMessages(portal: boolean, enabled = true) {
  return useQuery({
    queryKey: messagingKeys.unread(portal),
    queryFn: () => api<UnreadMessages>(portal ? '/portal/messages/unread' : '/conversations/unread'),
    refetchInterval: MESSAGE_RULES.pollUnreadMs,
    enabled,
    select: (r) => r.count,
  });
}

export function useConversations(mine: boolean) {
  return useInfiniteQuery({
    queryKey: messagingKeys.conversations(mine),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<Page<ConversationSummary>>(`/conversations?limit=20${mine ? '&mine=true' : ''}${pageParam ? `&cursor=${pageParam}` : ''}`),
    getNextPageParam: (last) => last.nextCursor,
    refetchInterval: 30_000,
  });
}

function merge(current: ChatMessage[], incoming: ChatMessage[], where: 'start' | 'end'): ChatMessage[] {
  const seen = new Set(current.map((m) => m.id));
  const fresh = incoming.filter((m) => !seen.has(m.id));
  if (!fresh.length) return current;
  return where === 'start' ? [...fresh, ...current] : [...current, ...fresh];
}

/**
 * Un chat abierto: trae la última página, pregunta por mensajes nuevos cada
 * pocos segundos (con el cursor del último que tiene) y marca leído lo que se
 * ve. El aviso (push o bandeja) lo manda la API.
 */
export function useChat(owner: ChatOwner) {
  const qc = useQueryClient();
  const path = base(owner);
  const [items, setItems] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [readByOther, setReadByOther] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const lastReadSent = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    setItems([]);
    setStatus('loading');
    lastReadSent.current = null;
    api<MessagePage>(path)
      .then((page) => {
        if (!alive) return;
        setItems(page.items);
        setHasMore(page.hasMore);
        setReadByOther(page.readByOtherSideAt);
        setStatus('ready');
      })
      .catch((err: Error) => {
        if (!alive) return;
        setError(err.message);
        setStatus('error');
      });
    return () => {
      alive = false;
    };
  }, [path]);

  // Mensajes nuevos cada pocos segundos, solo con la pestaña a la vista.
  useEffect(() => {
    if (status !== 'ready') return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      const last = itemsRef.current.at(-1);
      api<MessagePage>(last ? `${path}?after=${last.cursor}` : path)
        .then((page) => {
          setItems((cur) => merge(cur, page.items, 'end'));
          setReadByOther(page.readByOtherSideAt);
        })
        .catch(() => undefined);
    }, MESSAGE_RULES.pollOpenMs);
    return () => clearInterval(timer);
  }, [path, status]);

  // Marcar leído hasta el último mensaje de la otra parte.
  useEffect(() => {
    const lastOther = [...items].reverse().find((m) => !m.mine);
    if (!lastOther || lastReadSent.current === lastOther.id || document.hidden) return;
    lastReadSent.current = lastOther.id;
    api<void>(`${path}/read`, { method: 'POST', body: { upTo: lastOther.cursor } })
      .then(() => qc.invalidateQueries({ queryKey: ['messages'] }))
      .catch(() => {
        lastReadSent.current = null;
      });
  }, [items, path, qc]);

  const loadOlder = useCallback(async () => {
    const first = itemsRef.current[0];
    if (!first) return;
    setLoadingOlder(true);
    try {
      const page = await api<MessagePage>(`${path}?before=${first.cursor}`);
      setItems((cur) => merge(cur, page.items, 'start'));
      setHasMore(page.hasMore);
    } finally {
      setLoadingOlder(false);
    }
  }, [path]);

  const send = useCallback(
    async (body: string) => {
      const msg = await api<ChatMessage>(path, { method: 'POST', body: { body } });
      setItems((cur) => merge(cur, [msg], 'end'));
      void qc.invalidateQueries({ queryKey: ['messages', 'conversations'] });
      return msg;
    },
    [path, qc],
  );

  return { items, hasMore, readByOther, status, error, loadOlder, loadingOlder, send };
}
