import type { LearningResource, LearningResourceInput, LearningResourceSummary } from '@sn/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

const keys = { team: ['learning'] as const, portal: ['portal', 'learning'] as const };

export function useGuides() {
  return useQuery({ queryKey: keys.team, queryFn: () => api<LearningResourceSummary[]>('/learning-resources') });
}

export function useGuide(id: string | null) {
  return useQuery({ queryKey: [...keys.team, id], queryFn: () => api<LearningResource>(`/learning-resources/${id}`), enabled: !!id });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: keys.team });
}

export function useSaveGuide() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, body }: { id: string | null; body: LearningResourceInput }) =>
      api<LearningResource>(id ? `/learning-resources/${id}` : '/learning-resources', { method: id ? 'PUT' : 'POST', body }),
    onSuccess: invalidate,
  });
}

export function useCopyGuide() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id: string) => api<LearningResource>(`/learning-resources/${id}/copy`, { method: 'POST' }), onSuccess: invalidate });
}

export function useDeleteGuide() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id: string) => api<void>(`/learning-resources/${id}`, { method: 'DELETE' }), onSuccess: invalidate });
}

export function usePortalGuides() {
  return useQuery({ queryKey: keys.portal, queryFn: () => api<LearningResourceSummary[]>('/portal/learning-resources') });
}

export function usePortalGuide(id: string) {
  return useQuery({ queryKey: [...keys.portal, id], queryFn: () => api<LearningResource>(`/portal/learning-resources/${id}`) });
}
