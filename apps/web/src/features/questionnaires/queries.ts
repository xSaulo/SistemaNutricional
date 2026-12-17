import type {
  Page,
  PortalQuestionnaire,
  QuestionnaireComparison,
  QuestionnaireOverview,
  QuestionnaireResponse,
  QuestionnaireResponseSummary,
  QuestionnaireReviewItem,
  QuestionnaireTemplate,
  QuestionnaireTemplateSummary,
} from '@sn/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export const questionnaireKeys = {
  templates: (archived: boolean) => ['questionnaire-templates', archived] as const,
  template: (id: string) => ['questionnaire-templates', 'one', id] as const,
  reviews: ['questionnaire-reviews'] as const,
  overview: (clientId: string) => ['client', clientId, 'questionnaire'] as const,
  history: (clientId: string) => ['client', clientId, 'questionnaire', 'history'] as const,
  response: (clientId: string, id: string) => ['client', clientId, 'questionnaire', 'response', id] as const,
  compare: (clientId: string, weeks: number) => ['client', clientId, 'questionnaire', 'compare', weeks] as const,
  portal: ['portal', 'questionnaire'] as const,
  portalHistory: ['portal', 'questionnaire', 'history'] as const,
  portalResponse: (id: string) => ['portal', 'questionnaire', 'response', id] as const,
};

export function useQuestionnaireTemplates(archived = false) {
  return useQuery({
    queryKey: questionnaireKeys.templates(archived),
    queryFn: () => api<QuestionnaireTemplateSummary[]>(`/questionnaire-templates${archived ? '?archived=1' : ''}`),
  });
}

export function useQuestionnaireTemplate(id: string | null) {
  return useQuery({
    queryKey: questionnaireKeys.template(id ?? ''),
    queryFn: () => api<QuestionnaireTemplate>(`/questionnaire-templates/${id}`),
    enabled: !!id,
  });
}

/** Contestados que nadie ha revisado, de los clientes que el usuario atiende. */
export function useQuestionnaireReviews(enabled = true) {
  return useInfiniteQuery({
    queryKey: questionnaireKeys.reviews,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<Page<QuestionnaireReviewItem>>(`/questionnaire-reviews?limit=20${pageParam ? `&cursor=${pageParam}` : ''}`),
    getNextPageParam: (last) => last.nextCursor,
    enabled,
  });
}

export function useQuestionnaireOverview(clientId: string) {
  return useQuery({ queryKey: questionnaireKeys.overview(clientId), queryFn: () => api<QuestionnaireOverview>(`/clients/${clientId}/questionnaire`) });
}

export function useQuestionnaireHistory(clientId: string) {
  return useInfiniteQuery({
    queryKey: questionnaireKeys.history(clientId),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<Page<QuestionnaireResponseSummary>>(`/clients/${clientId}/questionnaire/responses?limit=10${pageParam ? `&cursor=${pageParam}` : ''}`),
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useQuestionnaireResponse(clientId: string, id: string | null) {
  return useQuery({
    queryKey: questionnaireKeys.response(clientId, id ?? ''),
    queryFn: () => api<QuestionnaireResponse>(`/clients/${clientId}/questionnaire/responses/${id}`),
    enabled: !!id,
  });
}

export function useQuestionnaireComparison(clientId: string, weeks: number) {
  return useQuery({
    queryKey: questionnaireKeys.compare(clientId, weeks),
    queryFn: () => api<QuestionnaireComparison>(`/clients/${clientId}/questionnaire/compare?weeks=${weeks}`),
  });
}

export function usePortalQuestionnaire() {
  return useQuery({ queryKey: questionnaireKeys.portal, queryFn: () => api<PortalQuestionnaire>('/portal/questionnaire') });
}

export function usePortalQuestionnaireHistory() {
  return useInfiniteQuery({
    queryKey: questionnaireKeys.portalHistory,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<Page<QuestionnaireResponseSummary>>(`/portal/questionnaire/history?limit=10${pageParam ? `&cursor=${pageParam}` : ''}`),
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function usePortalQuestionnaireResponse(id: string | null) {
  return useQuery({
    queryKey: questionnaireKeys.portalResponse(id ?? ''),
    queryFn: () => api<QuestionnaireResponse>(`/portal/questionnaire/responses/${id}`),
    enabled: !!id,
  });
}
