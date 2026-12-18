import { MESSAGE_RULES } from '@sn/shared';
import { CheckCheck, MessageCircle, SendHorizontal } from 'lucide-react';
import { FormEvent, KeyboardEvent, ReactNode, useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { ChatOwner, useChat } from './queries';
import { Loading } from '@/components/loading';

/**
 * Un chat: mensajes del más viejo al más nuevo, los propios a la derecha, y
 * la caja para escribir (Enter manda, Mayús + Enter baja de línea).
 */
export function ChatThread({
  owner,
  emptyText,
  disabledReason,
  header,
  className,
  fill,
}: {
  owner: ChatOwner;
  emptyText: string;
  /** Lo que va arriba del chat, como el nombre de la persona. */
  header?: ReactNode;
  /** Si no se puede escribir, por qué. */
  disabledReason?: string | null;
  className?: string;
  /** Ocupa todo el alto del contenedor (la bandeja «Mensajes») en vez de un máximo fijo. */
  fill?: boolean;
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
    <div className={cn('flex flex-col overflow-hidden rounded-xl border bg-card shadow-sm', className)}>
      {header && <div className="border-b px-4 py-3">{header}</div>}
      <div className={cn('min-h-72 flex-1 space-y-3 overflow-y-auto bg-muted/40 p-4', fill ? 'max-h-[60vh] lg:max-h-none lg:min-h-0' : 'max-h-[60vh]')} aria-live="polite">
        {chat.status === 'loading' ? (
          <Loading />
        ) : chat.status === 'error' ? (
          <Alert>{chat.error}</Alert>
        ) : chat.items.length === 0 ? (
          <div className="flex min-h-56 flex-col items-center justify-center gap-3 text-center">
            <div className="grid size-14 place-items-center rounded-2xl bg-secondary text-primary">
              <MessageCircle className="size-7" aria-hidden />
            </div>
            <p className="max-w-xs text-sm text-muted-foreground">{emptyText}</p>
          </div>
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
                {!m.mine && <p className="mb-1 px-1 text-xs font-semibold text-muted-foreground">{m.senderName}</p>}
                <div
                  className={cn(
                    'max-w-[85%] whitespace-pre-wrap break-words px-4 py-2.5 text-sm leading-relaxed shadow-sm',
                    m.mine ? 'rounded-xl rounded-br-md bg-primary text-primary-foreground' : 'rounded-xl rounded-bl-md border bg-card',
                  )}
                >
                  {m.body}
                </div>
                <p className="mt-1 px-1 text-xs text-muted-foreground">{formatDateTime(m.createdAt)}</p>
              </div>
            ))}
            {seen && (
              <p className="flex items-center justify-end gap-1 text-xs font-semibold text-primary">
                <CheckCheck className="size-3.5" aria-hidden />
                Visto
              </p>
            )}
          </>
        )}
        <div ref={bottom} />
      </div>
      <form onSubmit={submit} className="space-y-2 border-t bg-card p-3">
        {disabledReason ? (
          <p className="rounded-2xl bg-warning-soft px-4 py-3 text-sm">{disabledReason}</p>
        ) : (
          <>
            {sendError && <Alert>{sendError}</Alert>}
            <div className="flex items-end gap-2">
              <Textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={onKeyDown}
                maxLength={MESSAGE_RULES.maxLength}
                placeholder="Escribí un mensaje"
                aria-label="Mensaje"
                className="max-h-40 min-h-11 flex-1 resize-none rounded-xl py-2.5"
                rows={1}
                disabled={chat.status !== 'ready'}
              />
              <Button
                type="submit"
                size="icon"
                className="size-11 shrink-0 rounded-full"
                aria-label={sending ? 'Enviando' : 'Enviar'}
                disabled={sending || !draft.trim() || chat.status !== 'ready'}
              >
                <SendHorizontal className="size-5" aria-hidden />
              </Button>
            </div>
            <p className="hidden px-2 text-xs text-muted-foreground sm:block">Enter para enviar · Mayús + Enter para bajar de línea</p>
          </>
        )}
      </form>
    </div>
  );
}
