import type { AdherenceReport, ChecklistDay, ChecklistMark, ChecklistUnmark } from '@sn/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export const checklistKeys = {
  portalDay: (date: string) => ['portal', 'checklist', date] as const,
  portalAdherence: ['portal', 'adherence'] as const,
  clientDay: (clientId: string, date: string) => ['client', clientId, 'checklist', date] as const,
  clientAdherence: (clientId: string, from: string, to: string) => ['client', clientId, 'adherence', from, to] as const,
};

const dateQuery = (date: string) => (date ? `?date=${date}` : '');

/** El día del cliente en su portal. Sin fecha, el de hoy (lo decide la API con la zona de la organización). */
export function usePortalDay(date: string) {
  return useQuery({
    queryKey: checklistKeys.portalDay(date),
    queryFn: () => api<ChecklistDay>(`/portal/checklist${dateQuery(date)}`),
    placeholderData: keepPreviousData,
  });
}

export function usePortalAdherence(from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: [...checklistKeys.portalAdherence, from, to],
    queryFn: () => api<AdherenceReport>(`/portal/adherence?from=${from}&to=${to}`),
    enabled: enabled && !!from && !!to,
  });
}

export function useClientDay(clientId: string, date: string) {
  return useQuery({
    queryKey: checklistKeys.clientDay(clientId, date),
    queryFn: () => api<ChecklistDay>(`/clients/${clientId}/checklist${dateQuery(date)}`),
    placeholderData: keepPreviousData,
  });
}

export function useClientAdherence(clientId: string, from: string, to: string) {
  return useQuery({
    queryKey: checklistKeys.clientAdherence(clientId, from, to),
    queryFn: () => api<AdherenceReport>(`/clients/${clientId}/adherence?from=${from}&to=${to}`),
    enabled: !!from && !!to,
    placeholderData: keepPreviousData,
  });
}

export type ChecklistAction =
  | { kind: 'mark'; body: ChecklistMark }
  | { kind: 'unmark'; body: ChecklistUnmark }
  | { kind: 'water'; date: string; quantityMl: number }
  | { kind: 'removeWater'; date: string; id: string };

/** Marcas del portal. Cada respuesta trae el día completo, que reemplaza al guardado. */
export function useChecklistActions(key: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: ChecklistAction) => {
      switch (a.kind) {
        case 'mark':
          return api<ChecklistDay>('/portal/checklist/marks', { method: 'POST', body: a.body });
        case 'unmark':
          return api<ChecklistDay>('/portal/checklist/unmark', { method: 'POST', body: a.body });
        case 'water':
          return api<ChecklistDay>('/portal/checklist/water', { method: 'POST', body: { date: a.date, quantityMl: a.quantityMl } });
        case 'removeWater':
          return api<ChecklistDay>(`/portal/checklist/water/${a.id}?date=${a.date}`, { method: 'DELETE' });
      }
    },
    onSuccess: (day) => {
      qc.setQueryData(checklistKeys.portalDay(key), day);
      if (key !== day.date) qc.setQueryData(checklistKeys.portalDay(day.date), day);
      void qc.invalidateQueries({ queryKey: checklistKeys.portalAdherence });
    },
  });
}
