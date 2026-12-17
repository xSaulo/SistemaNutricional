import { MESSAGE_RULES } from '@sn/shared';
import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { ChatOwner, useChat } from './queries';

/**
 * Un chat: mensajes del más viejo al más nuevo, los propios a la derecha, y
 * la caja para escribir (Enter manda, Mayús + Enter baja de línea).
 */
export function ChatThread({
  owner,
  emptyText,
  disabledReason,
  className,
}: {
  owner: ChatOwner;
  emptyText: string;
  /** Si no se puede escribir, por qué. */
  disabledReason?: string | null;
  className?: string;
}) {
  const chat = useChat(owner);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const lastId = chat.items.at(-1)?.id;

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [lastId]);

  const lastMine = [...chat.items].reverse().find((m) => m.mine);
  const seen = !!lastMine && !!chat.readByOther && chat.readByOther >= lastMine.createdAt && chat.items.at(-1)?.id === lastMine.id;

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setSendError(null);
    try {
      await chat.send(body);
      setDraft('');
    } catch (err) {
      setSendError((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  }

  return (
    <div className={cn('flex flex-col rounded-lg border bg-card', className)}>
      <div className="max-h-[60vh] min-h-64 flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {chat.status === 'loading' ? (
          <p className="text-sm text-muted-foreground">Cargando…</p>
        ) : chat.status === 'error' ? (
          <Alert>{chat.error}</Alert>
        ) : chat.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{emptyText}</p>
        ) : (
          <>
            {chat.hasMore && (
              <div className="text-center">
                <Button variant="ghost" size="sm" disabled={chat.loadingOlder} onClick={() => void chat.loadOlder()}>
                  {chat.loadingOlder ? 'Cargando…' : 'Ver mensajes anteriores'}
                </Button>
              </div>
            )}
            {chat.items.map((m) => (
              <div key={m.id} className={cn('flex flex-col', m.mine ? 'items-end' : 'items-start')}>
                <div
                  className={cn(
                    'max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm',
                    m.mine ? 'bg-primary text-primary-foreground' : 'bg-muted',
                  )}
                >
                  {m.body}
                </div>
                <p className="mt-0.5 px-1 text-xs text-muted-foreground">
                  {m.mine ? '' : `${m.senderName} · `}
                  {formatDateTime(m.createdAt)}
                </p>
              </div>
            ))}
            {seen && <p className="text-right text-xs text-muted-foreground">Visto</p>}
          </>
        )}
        <div ref={bottom} />
      </div>
      <form onSubmit={submit} className="space-y-2 border-t p-3">
        {disabledReason ? (
          <p className="text-sm text-muted-foreground">{disabledReason}</p>
        ) : (
          <>
            {sendError && <Alert>{sendError}</Alert>}
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              maxLength={MESSAGE_RULES.maxLength}
              placeholder="Escribí un mensaje"
              aria-label="Mensaje"
              className="min-h-16"
              disabled={chat.status !== 'ready'}
            />
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">Enter para enviar · Mayús + Enter para bajar de línea</p>
              <Button type="submit" size="sm" disabled={sending || !draft.trim() || chat.status !== 'ready'}>
                {sending ? 'Enviando…' : 'Enviar'}
              </Button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}
