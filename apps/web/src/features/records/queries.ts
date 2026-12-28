import type { ClientConsentState, ClientDocument, Condition, ConsentDocument, Consultation, CustomFieldDefinition, Intake, Medication, Page } from '@sn/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export const recordKeys = {
  intake: (clientId: string) => ['client', clientId, 'intake'] as const,
  conditions: (clientId: string) => ['client', clientId, 'conditions'] as const,
  medications: (clientId: string) => ['client', clientId, 'medications'] as const,
  consultations: (clientId: string) => ['client', clientId, 'consultations'] as const,
  documents: (clientId: string) => ['client', clientId, 'documents'] as const,
  consents: (clientId: string) => ['client', clientId, 'consents'] as const,
  consentDocuments: ['consent-documents'] as const,
};

export function useIntake(clientId: string) {
  return useQuery({
    queryKey: recordKeys.intake(clientId),
    queryFn: () => api<Intake>(`/clients/${clientId}/intake`),
  });
}

export function useConditions(clientId: string, enabled = true) {
  return useQuery({
    queryKey: recordKeys.conditions(clientId),
    queryFn: () => api<Condition[]>(`/clients/${clientId}/conditions`),
    enabled,
  });
}

export function useMedications(clientId: string, enabled = true) {
  return useQuery({
    queryKey: recordKeys.medications(clientId),
    queryFn: () => api<Medication[]>(`/clients/${clientId}/medications`),
    enabled,
  });
}

export function useConsultations(clientId: string) {
  return useInfiniteQuery({
    queryKey: recordKeys.consultations(clientId),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<Page<Consultation>>(`/clients/${clientId}/consultations?limit=20${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useDocuments(clientId: string) {
  return useQuery({
    queryKey: recordKeys.documents(clientId),
    queryFn: () => api<ClientDocument[]>(`/clients/${clientId}/documents`),
  });
}

export function useClientConsents(clientId: string, enabled = true) {
  return useQuery({
    queryKey: recordKeys.consents(clientId),
    queryFn: () => api<ClientConsentState>(`/clients/${clientId}/consents`),
    enabled,
  });
}

/** Textos de consentimiento de la organización (los borradores solo los ve quien administra). */
export function useConsentDocuments(enabled = true) {
  return useQuery({
    queryKey: recordKeys.consentDocuments,
    queryFn: () => api<ConsentDocument[]>('/consent-documents'),
    enabled,
    staleTime: 60_000,
  });
}

/** Campos propios activos de una parte del expediente. */
export function useCustomFieldsFor(entity: 'client_intake' | 'consultation' | 'measurement_session') {
  return useQuery({
    queryKey: ['custom-fields', entity],
    queryFn: () => api<CustomFieldDefinition[]>(`/custom-fields?entity=${entity}`),
    staleTime: 60_000,
  });
}
