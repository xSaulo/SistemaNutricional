import type { AppNotification, NotificationCategory } from '@sn/shared';
import { useNavigate } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { PreferencesCard } from '@/features/notifications/preferences-card';
import { PushCard } from '@/features/notifications/push-card';
import { useInbox, useMarkRead } from '@/features/notifications/queries';
import { RemindersCard } from '@/features/reminders/reminders-card';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';

const MEMBER_CATEGORIES: NotificationCategory[] = ['questionnaires', 'messages', 'system'];
const CLIENT_CATEGORIES: NotificationCategory[] = ['reminders', 'questionnaires', 'plans', 'messages', 'system'];

function Inbox() {
  const inbox = useInbox();
  const mark = useMarkRead();
  const navigate = useNavigate();
  const items = inbox.data?.pages.flatMap((p) => p.items) ?? [];
  const open = (n: AppNotification) => {
    if (!n.readAt) mark.mutate(n.id);
    if (n.url?.startsWith('/')) navigate(n.url);
  };
  return (
    <Card>
      <CardContent className="p-0">
        {inbox.error && <Alert className="m-4">{inbox.error.message}</Alert>}
        {inbox.isLoading ? (
          <p className="p-6 text-sm text-muted-foreground">Cargando…</p>
        ) : items.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">No tenés avisos todavía.</p>
        ) : (
          <ul className="divide-y">
            {items.map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => open(n)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted sm:px-6">
                  <span aria-hidden="true" className={cn('mt-2 size-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-primary')} />
                  <span className="min-w-0 flex-1">
                    <span className={cn('block', !n.readAt && 'font-medium')}>
                      {n.title}
                      {!n.readAt && <span className="sr-only"> (sin leer)</span>}
                    </span>
                    {n.body && <span className="block text-sm text-muted-foreground">{n.body}</span>}
                    <span className="block text-xs text-muted-foreground">{formatDateTime(n.createdAt)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {inbox.hasNextPage && (
          <div className="border-t p-3 text-center">
            <Button variant="ghost" size="sm" disabled={inbox.isFetchingNextPage} onClick={() => inbox.fetchNextPage()}>
              Ver más
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Bandeja de avisos y ajustes. En el portal incluye los recordatorios del cliente. */
export function NotificationsPage({ portal }: { portal: boolean }) {
  const mark = useMarkRead();
  return (
    <div className="space-y-6">
      <PageHeader
        title="Avisos"
        actions={
          <Button variant="outline" size="sm" disabled={mark.isPending} onClick={() => mark.mutate('all')}>
            Marcar todo como leído
          </Button>
        }
      />
      <div className={cn('grid gap-6', !portal && 'lg:grid-cols-[1fr_22rem]')}>
        <Inbox />
        <div className="space-y-6">
          <PushCard />
          {portal && <RemindersCard clientId={null} editable />}
          <PreferencesCard categories={portal ? CLIENT_CATEGORIES : MEMBER_CATEGORIES} />
        </div>
      </div>
    </div>
  );
}
