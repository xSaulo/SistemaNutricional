import type { ClientDetail, CustomFieldDefinition, MemberSummary } from '@sn/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export const clientKey = (id: string) => ['client', id] as const;

export function useClient(id: string) {
  return useQuery({ queryKey: clientKey(id), queryFn: () => api<ClientDetail>(`/clients/${id}`) });
}

/** Campos propios activos del expediente del cliente. */
export function useClientCustomFields() {
  return useQuery({ queryKey: ['custom-fields', 'client'], queryFn: () => api<CustomFieldDefinition[]>('/custom-fields?entity=client'), staleTime: 60_000 });
}

/** Miembros activos del equipo (para elegir profesional principal o equipo de atención). */
export function useActiveMembers(enabled = true) {
  return useQuery({
    queryKey: ['members'],
    queryFn: () => api<MemberSummary[]>('/members'),
    enabled,
    staleTime: 60_000,
    select: (list) => list.filter((m) => m.status === 'active'),
  });
}

export function memberName(m: { firstName: string; lastName: string }): string {
  return `${m.firstName} ${m.lastName}`.trim();
}
