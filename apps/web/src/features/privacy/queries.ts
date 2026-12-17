import type { DataExport, DataRequest, DataRequestCreate, DataRequestUpdate, Page } from '@sn/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Dónde están las rutas: el portal del cliente o la ficha de un cliente. */
export type PrivacyOwner = { kind: 'portal' } | { kind: 'client'; clientId: string };

const base = (o: PrivacyOwner) => (o.kind === 'portal' ? '/portal/privacy' : `/clients/${o.clientId}/privacy`);
const key = (o: PrivacyOwner) => ['privacy', o.kind === 'portal' ? 'portal' : o.clientId] as const;

export function exportFileUrl(o: PrivacyOwner, id: string) {
  return `/api${base(o)}/exports/${id}/file`;
}

/** Mientras haya una en cola, vuelve a preguntar cada pocos segundos. */
export function useExports(o: PrivacyOwner) {
  return useQuery({
    queryKey: [...key(o), 'exports'],
    queryFn: () => api<DataExport[]>(`${base(o)}/exports`),
    refetchInterval: (q) => (q.state.data?.some((e) => e.status === 'pending' || e.status === 'processing') ? 5_000 : false),
  });
}

export function useRequestExport(o: PrivacyOwner) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<DataExport>(`${base(o)}/exports`, { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: [...key(o), 'exports'] }),
  });
}

export function useClientRequests(o: PrivacyOwner) {
  return useQuery({ queryKey: [...key(o), 'requests'], queryFn: () => api<DataRequest[]>(`${base(o)}/requests`) });
}

export function useCreateRequest(o: PrivacyOwner) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: DataRequestCreate) => api<DataRequest>(`${base(o)}/requests`, { method: 'POST', body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [...key(o), 'requests'] });
      void qc.invalidateQueries({ queryKey: ['privacy', 'requests'] });
    },
  });
}

/** Lista del equipo: abiertas por fecha límite, cerradas de la más reciente. */
export function useDataRequests(state: 'open' | 'closed') {
  return useInfiniteQuery({
    queryKey: ['privacy', 'requests', state],
    queryFn: ({ pageParam }) =>
      api<Page<DataRequest>>(`/privacy/requests?state=${state}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useDataRequestCount(enabled: boolean) {
  return useQuery({
    queryKey: ['privacy', 'requests', 'count'],
    queryFn: () => api<{ open: number; overdue: number }>('/privacy/requests/count'),
    enabled,
    staleTime: 60_000,
  });
}

export function useUpdateDataRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: DataRequestUpdate }) => api<DataRequest>(`/privacy/requests/${id}`, { method: 'PATCH', body }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['privacy', 'requests'] });
      void qc.invalidateQueries({ queryKey: ['privacy', r.clientId, 'requests'] });
    },
  });
}
