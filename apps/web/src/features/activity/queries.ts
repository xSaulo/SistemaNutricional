import type { ClientDayActivity } from '@sn/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export const dayActivityKey = (clientId: string, date: string) => ['client', clientId, 'day-activity', date] as const;

/** El seguimiento del día del cliente (D160). Sin fecha, el de hoy en la zona de la organización. */
export function useClientDayActivity(clientId: string, date: string, enabled = true) {
  return useQuery({
    queryKey: dayActivityKey(clientId, date),
    queryFn: () => api<ClientDayActivity>(`/clients/${clientId}/day-activity${date ? `?date=${date}` : ''}`),
    placeholderData: keepPreviousData,
    enabled,
    // Lo que el cliente marca llega solo: se vuelve a pedir cada minuto mientras se mira.
    refetchInterval: 60_000,
  });
}
