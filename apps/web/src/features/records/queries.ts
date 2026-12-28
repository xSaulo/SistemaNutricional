import type {
  ClientConsentState,
  ClientDocument,
  Condition,
  ConsentDocument,
  Consultation,
  ConsultationLink,
  ConsultationRecord,
  CustomFieldDefinition,
  Intake,
  Medication,
  Page,
} from '@sn/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export const recordKeys = {
  intake: (clientId: string) => ['client', clientId, 'intake'] as const,
  conditions: (clientId: string) => ['client', clientId, 'conditions'] as const,
  medications: (clientId: string) => ['client', clientId, 'medications'] as const,
  consultations: (clientId: string) => ['client', clientId, 'consultations'] as const,
  consultationRecord: (clientId: string, id: string) => ['client', clientId, 'consultations', id, 'record'] as const,
  consultationLinks: ['consultation-links'] as const,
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

export function useConsultations(clientId: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: recordKeys.consultations(clientId),
    enabled,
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

/** Consultas ligadas a esas citas (D157): para «Iniciar» o «Continuar consulta». */
export function useConsultationLinks(appointmentIds: readonly string[], enabled = true) {
  const ids = [...new Set(appointmentIds)].sort().slice(0, 100);
  return useQuery({
    queryKey: [...recordKeys.consultationLinks, ids],
    queryFn: () => api<ConsultationLink[]>(`/consultations/by-appointment?appointmentIds=${ids.join(',')}`),
    enabled: enabled && ids.length > 0,
    select: (rows) => new Map(rows.map((r) => [r.appointmentId, r])),
  });
}

/** Registro y bitácora de una consulta (D157). */
export function useConsultationRecord(clientId: string, id: string, enabled = true) {
  return useQuery({
    queryKey: recordKeys.consultationRecord(clientId, id),
    queryFn: () => api<ConsultationRecord>(`/clients/${clientId}/consultations/${id}/record`),
    enabled,
  });
}
