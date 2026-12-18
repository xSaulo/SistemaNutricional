import type { AppNotification, NotificationCategory } from '@sn/shared';
import { Bell, BellOff, CalendarDays, ClipboardList, Info, LucideIcon, MessageCircle, Salad } from 'lucide-react';
import { useNavigate } from 'react-router';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { PreferencesCard } from '@/features/notifications/preferences-card';
import { PushCard } from '@/features/notifications/push-card';
import { useInbox, useMarkRead } from '@/features/notifications/queries';
import { RemindersCard } from '@/features/reminders/reminders-card';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';

const MEMBER_CATEGORIES: NotificationCategory[] = ['questionnaires', 'messages', 'system'];
const CLIENT_CATEGORIES: NotificationCategory[] = ['reminders', 'questionnaires', 'plans', 'messages', 'system'];

const CATEGORY_ICON: Record<NotificationCategory, LucideIcon> = {
  reminders: Bell,
  questionnaires: ClipboardList,
  plans: Salad,
  appointments: CalendarDays,
  messages: MessageCircle,
  system: Info,
};

function Inbox() {
  const inbox = useInbox();
  const mark = useMarkRead();
  const navigate = useNavigate();
  const items = inbox.data?.pages.flatMap((p) => p.items) ?? [];
  const open = (n: AppNotification) => {
    if (!n.readAt) mark.mutate(n.id);
    if (n.url?.startsWith('/')) navigate(n.url);
  };
  if (inbox.isLoading) return <p className="text-sm text-muted-foreground">Cargando…</p>;
  if (inbox.error) return <Alert>{inbox.error.message}</Alert>;
  if (items.length === 0) return <EmptyState icon={BellOff} title="Todo al día" description="Aquí te avisamos de mensajes, cuestionarios y citas nuevas." />;
  return (
    <section className="overflow-hidden rounded-3xl border bg-card shadow-sm" aria-label="Avisos">
      <ul className="divide-y">
        {items.map((n) => {
          const Icon = CATEGORY_ICON[n.category] ?? Info;
          return (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => open(n)}
                className={cn('flex w-full items-start gap-4 px-4 py-4 text-left transition-colors hover:bg-muted sm:px-5', !n.readAt && 'bg-secondary/40')}
              >
                <span
                  aria-hidden
                  className={cn('grid size-11 shrink-0 place-items-center rounded-2xl', n.readAt ? 'bg-muted text-muted-foreground' : 'bg-primary text-primary-foreground')}
                >
                  <Icon className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn('block', n.readAt ? 'font-medium' : 'font-bold')}>
                    {n.title}
                    {!n.readAt && <span className="sr-only"> (sin leer)</span>}
                  </span>
                  {n.body && <span className="mt-0.5 block text-sm text-muted-foreground">{n.body}</span>}
                  <span className="mt-1 block text-xs text-muted-foreground">{formatDateTime(n.createdAt)}</span>
                </span>
                {!n.readAt && <span aria-hidden className="mt-2 size-2.5 shrink-0 rounded-full bg-attention" />}
              </button>
            </li>
          );
        })}
      </ul>
      {inbox.hasNextPage && (
        <div className="border-t p-3 text-center">
          <Button variant="ghost" size="sm" disabled={inbox.isFetchingNextPage} onClick={() => inbox.fetchNextPage()}>
            Ver más
          </Button>
        </div>
      )}
    </section>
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
      <div className={cn('grid items-start gap-6', !portal && 'lg:grid-cols-[1fr_22rem]')}>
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
