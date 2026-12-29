import { type AdherenceReport, adherenceScore, type ChecklistDay, type ChecklistFood, type ChecklistMark, type ChecklistUnmark } from '@sn/shared';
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
  | { kind: 'food'; body: ChecklistFood }
  | { kind: 'water'; date: string; quantityMl: number }
  | { kind: 'removeWater'; date: string; id: string };

const CHECKLIST_MUTATION = ['portal', 'checklist', 'mark'] as const;

/** Marcas del portal. Cada respuesta trae el día completo, que reemplaza al guardado. */
export function useChecklistActions(key: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: CHECKLIST_MUTATION,
    mutationFn: (a: ChecklistAction) => {
      switch (a.kind) {
        case 'mark':
          return api<ChecklistDay>('/portal/checklist/marks', { method: 'POST', body: a.body });
        case 'unmark':
          return api<ChecklistDay>('/portal/checklist/unmark', { method: 'POST', body: a.body });
        case 'food':
          return api<ChecklistDay>('/portal/checklist/foods', { method: 'POST', body: a.body });
        case 'water':
          return api<ChecklistDay>('/portal/checklist/water', { method: 'POST', body: { date: a.date, quantityMl: a.quantityMl } });
        case 'removeWater':
          return api<ChecklistDay>(`/portal/checklist/water/${a.id}?date=${a.date}`, { method: 'DELETE' });
      }
    },
    // Los checks se ven al instante (y las calorías suman) mientras la API responde (D163).
    onMutate: async (a) => {
      const k = checklistKeys.portalDay(key);
      await qc.cancelQueries({ queryKey: k });
      const before = qc.getQueryData<ChecklistDay>(k);
      if (before) qc.setQueryData(k, optimistic(before, a));
      return { before };
    },
    onError: (_e, _a, ctx) => {
      if (qc.isMutating({ mutationKey: CHECKLIST_MUTATION }) <= 1) {
        if (ctx?.before) qc.setQueryData(checklistKeys.portalDay(key), ctx.before);
      }
      void qc.invalidateQueries({ queryKey: checklistKeys.portalDay(key) });
    },
    onSuccess: (day) => {
      // Con otros checks en camino se deja lo que ya se ve; el último trae el día completo.
      if (qc.isMutating({ mutationKey: CHECKLIST_MUTATION }) > 1) return;
      qc.setQueryData(checklistKeys.portalDay(key), day);
      if (key !== day.date) qc.setQueryData(checklistKeys.portalDay(day.date), day);
      void qc.invalidateQueries({ queryKey: checklistKeys.portalAdherence });
    },
  });
}

/**
 * Lo que la API va a devolver al marcar una comida o un alimento, para
 * mostrarlo antes de la respuesta. Sigue las reglas de ChecklistService:
 * al completar la opción la comida queda cumplida, y al desmarcar un alimento
 * de una comida cumplida quedan los demás marcados.
 */
export function optimistic(day: ChecklistDay, a: ChecklistAction): ChecklistDay {
  return withSummary(optimisticMarks(day, a));
}

/** Vuelve a contar las comidas y suplementos cumplidos y la nota del día, como la API. */
function withSummary(day: ChecklistDay): ChecklistDay {
  const s = day.summary;
  const mealsDone = day.meals.filter((m) => m.entry?.status === 'done').length;
  const supplementsDone = day.supplements.filter((x) => x.entry?.status === 'done').length;
  if (mealsDone === s.mealsDone && supplementsDone === s.supplementsDone) return day;
  const scorePct = adherenceScore({ ...s, mealsDone, supplementsDone });
  return { ...day, summary: { ...s, mealsDone, supplementsDone, scorePct } };
}

function optimisticMarks(day: ChecklistDay, a: ChecklistAction): ChecklistDay {
  const now = new Date().toISOString();
  if (a.kind === 'food') {
    const { mealId, itemId, checked } = a.body;
    return {
      ...day,
      meals: day.meals.map((m) => {
        if (m.id !== mealId) return m;
        const option = m.options.find((o) => o.items.some((i) => i.id === itemId));
        if (!option) return m;
        const ids = option.items.map((i) => i.id);
        const next = new Set(
          m.entry?.status === 'done' ? (m.entry.optionId === option.id ? ids : []) : m.checkedItems.filter((id) => ids.includes(id)),
        );
        if (checked) next.add(itemId);
        else next.delete(itemId);
        if (next.size === ids.length) {
          return { ...m, checkedItems: [], entry: { status: 'done', optionId: option.id, note: m.entry?.note ?? null, recordedAt: now } };
        }
        return { ...m, entry: null, checkedItems: ids.filter((id) => next.has(id)) };
      }),
    };
  }
  if ((a.kind === 'mark' || a.kind === 'unmark') && a.body.itemType === 'meal') {
    const body = a.body;
    return {
      ...day,
      meals: day.meals.map((m) =>
        m.id !== body.refId
          ? m
          : {
              ...m,
              checkedItems: [],
              entry:
                a.kind === 'mark'
                  ? {
                      status: a.body.status,
                      optionId: a.body.status === 'done' ? (a.body.optionId ?? null) : null,
                      note: a.body.note ?? null,
                      recordedAt: now,
                    }
                  : null,
            },
      ),
    };
  }
  if ((a.kind === 'mark' || a.kind === 'unmark') && a.body.itemType === 'supplement') {
    const body = a.body;
    return {
      ...day,
      supplements: day.supplements.map((x) =>
        x.id !== body.refId
          ? x
          : { ...x, entry: a.kind === 'mark' ? { status: a.body.status, optionId: null, note: a.body.note ?? null, recordedAt: now } : null },
      ),
    };
  }
  return day;
}
