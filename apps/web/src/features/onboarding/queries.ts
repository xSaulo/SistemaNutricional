import type { ClientOnboarding } from '@sn/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Arranque de un cliente (D144). Se vuelve a pedir al volver al Resumen, para que muestre lo recién hecho. */
export function useClientOnboarding(clientId: string, enabled = true) {
  return useQuery({
    queryKey: ['clients', 'onboarding', clientId],
    queryFn: () => api<ClientOnboarding>(`/clients/${clientId}/onboarding`),
    enabled,
  });
}
