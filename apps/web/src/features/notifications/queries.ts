import type { AppNotification, NotificationPreference, NotificationPreferencesInput, Page, PushConfig, ReminderCreate, ReminderList, ReminderUpdate } from '@sn/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { currentPushSubscription, subscribePush, unsubscribePush } from '@/lib/push';

export const notificationKeys = {
  all: ['notifications'] as const,
  unread: ['notifications', 'unread'] as const,
  inbox: ['notifications', 'inbox'] as const,
  preferences: ['notifications', 'preferences'] as const,
  push: ['notifications', 'push'] as const,
  device: ['notifications', 'push', 'device'] as const,
  reminders: (clientId: string | null) => (clientId ? (['client', clientId, 'reminders'] as const) : (['portal', 'reminders'] as const)),
};

/** No leídos, para el número de la campana. Se refresca cada minuto. */
export function useUnreadCount() {
  return useQuery({
    queryKey: notificationKeys.unread,
    queryFn: () => api<{ count: number }>('/notifications/unread-count'),
    refetchInterval: 60_000,
    select: (r) => r.count,
  });
}

export function useInbox() {
  return useInfiniteQuery({
    queryKey: notificationKeys.inbox,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<Page<AppNotification>>(`/notifications?limit=20${pageParam ? `&cursor=${pageParam}` : ''}`),
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string | 'all') => (id === 'all' ? api<void>('/notifications/read-all', { method: 'POST' }) : api<void>(`/notifications/${id}/read`, { method: 'POST' })),
    onSuccess: () => qc.invalidateQueries({ queryKey: notificationKeys.all }),
  });
}

export function useNotificationPreferences() {
  return useQuery({ queryKey: notificationKeys.preferences, queryFn: () => api<NotificationPreference[]>('/notifications/preferences') });
}

export function useSavePreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: NotificationPreferencesInput) => api<NotificationPreference[]>('/notifications/preferences', { method: 'PUT', body: input }),
    onSuccess: (data) => qc.setQueryData(notificationKeys.preferences, data),
  });
}

export function usePushConfig() {
  return useQuery({ queryKey: notificationKeys.push, queryFn: () => api<PushConfig>('/notifications/push'), staleTime: Infinity });
}

/** Si este dispositivo ya tiene el push activado. */
export function useDevicePush() {
  return useQuery({ queryKey: notificationKeys.device, queryFn: async () => !!(await currentPushSubscription()) });
}

export function useTogglePush() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ on, publicKey }: { on: boolean; publicKey: string | null }) => {
      if (on) {
        if (!publicKey) throw new Error('El servidor todavía no tiene el push configurado.');
        const sub = await subscribePush(publicKey);
        await api<void>('/notifications/push/subscriptions', { method: 'POST', body: sub });
      } else {
        const endpoint = await unsubscribePush();
        if (endpoint) await api<void>('/notifications/push/unsubscribe', { method: 'POST', body: { endpoint } });
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: notificationKeys.device }),
  });
}

// -----------------------------------------------------------------------------
// Recordatorios (clientId null: el portal del cliente)
// -----------------------------------------------------------------------------

const remindersPath = (clientId: string | null) => (clientId ? `/clients/${clientId}/reminders` : '/portal/reminders');

export function useReminders(clientId: string | null) {
  return useQuery({ queryKey: notificationKeys.reminders(clientId), queryFn: () => api<ReminderList>(remindersPath(clientId)) });
}

export type ReminderAction = { kind: 'create'; body: ReminderCreate } | { kind: 'update'; id: string; body: ReminderUpdate } | { kind: 'remove'; id: string };

export function useReminderActions(clientId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: ReminderAction) => {
      const base = remindersPath(clientId);
      if (a.kind === 'create') return api<ReminderList>(base, { method: 'POST', body: a.body });
      if (a.kind === 'update') return api<ReminderList>(`${base}/${a.id}`, { method: 'PATCH', body: a.body });
      return api<ReminderList>(`${base}/${a.id}`, { method: 'DELETE' });
    },
    onSuccess: (data) => qc.setQueryData(notificationKeys.reminders(clientId), data),
  });
}
