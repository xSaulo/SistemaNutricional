import type { Appointment, ClientDetail, Lead, LeadConvertInput, LeadInput, LeadPage, LeadStatus, LeadStatusInput, PublicSite, SiteInput, SiteSettings, SlotList } from '@sn/shared';
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';

/** Sitio publicado de la organización de esta dirección; null si no hay. */
export function usePublicSite() {
  return useQuery({
    queryKey: ['public-site'],
    queryFn: async () => {
      try {
        return await api<PublicSite>('/public/site', { retry: false });
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) return null;
        throw err;
      }
    },
    staleTime: 5 * 60_000,
  });
}

export function useSendLead() {
  return useMutation({ mutationFn: (body: LeadInput) => api<{ ok: true }>('/public/leads', { method: 'POST', body, retry: false }) });
}

export function useSiteSettings(enabled = true) {
  return useQuery({ queryKey: ['site'], queryFn: () => api<SiteSettings>('/site'), enabled });
}

export function useSaveSite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SiteInput) => api<SiteSettings>('/site', { method: 'PUT', body }),
    onSuccess: (data) => {
      qc.setQueryData(['site'], data);
      void qc.invalidateQueries({ queryKey: ['public-site'] });
    },
  });
}

export function useLeads(status: LeadStatus | 'all') {
  return useInfiniteQuery({
    queryKey: ['leads', status],
    queryFn: ({ pageParam }) => api<LeadPage>(`/leads?status=${status}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useNewLeadCount(enabled: boolean) {
  return useQuery({
    queryKey: ['leads', 'new-count'],
    queryFn: async () => (await api<{ count: number }>('/leads/new-count')).count,
    enabled,
    staleTime: 60_000,
  });
}

export function useSetLeadStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: LeadStatusInput }) => api<Lead>(`/leads/${id}`, { method: 'PATCH', body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['leads'] }),
  });
}

export function useConvertLead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: LeadConvertInput }) =>
      api<{ lead: Lead; client: ClientDetail; appointment: Appointment | null }>(`/leads/${id}/convert`, { method: 'POST', body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['leads'] });
      void qc.invalidateQueries({ queryKey: ['clients'] });
      void qc.invalidateQueries({ queryKey: ['appointments'] });
    },
  });
}

/** Espacios libres de alguien del equipo para agendar al cerrar con un interesado (D154). */
export function useTeamSlots(q: { membershipId: string; serviceId: string; from: string; to: string } | null) {
  return useQuery({
    queryKey: ['appointments', 'slots', q],
    queryFn: () => {
      const params = new URLSearchParams({ membershipId: q!.membershipId, from: q!.from, to: q!.to });
      if (q!.serviceId) params.set('serviceId', q!.serviceId);
      return api<SlotList>(`/appointments/slots?${params}`);
    },
    enabled: !!q,
    placeholderData: keepPreviousData,
  });
}
