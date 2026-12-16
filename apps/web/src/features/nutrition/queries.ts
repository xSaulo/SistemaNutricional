import type { Food, FoodGroup, FoodGroupCode, MealPlan, MealPlanSummary, Page } from '@sn/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

export const nutritionKeys = {
  groups: ['food-groups'] as const,
  foods: ['foods'] as const,
  foodSearch: (q: string, group: string, scope: string, inactive: boolean) => ['foods', 'search', q, group, scope, inactive] as const,
  foodsByIds: (ids: string) => ['foods', 'ids', ids] as const,
  plans: (clientId: string) => ['client', clientId, 'meal-plans'] as const,
  plan: (clientId: string, id: string) => ['client', clientId, 'meal-plans', id] as const,
  templates: (archived: boolean) => ['meal-plan-templates', archived] as const,
  template: (id: string) => ['meal-plan-templates', 'one', id] as const,
};

export function useFoodGroups() {
  return useQuery({ queryKey: nutritionKeys.groups, queryFn: () => api<FoodGroup[]>('/food-groups'), staleTime: 5 * 60_000 });
}

/** Valor que espera un rato sin cambios antes de usarse (para buscar mientras se escribe). */
export function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function useFoodSearch(opts: {
  q: string;
  group?: FoodGroupCode | '';
  scope?: 'all' | 'own';
  includeInactive?: boolean;
  cursor?: string | null;
  enabled?: boolean;
}) {
  const { q, group = '', scope = 'all', includeInactive = false, cursor = null, enabled = true } = opts;
  const params = new URLSearchParams({ limit: '20', scope });
  if (q.trim()) params.set('q', q.trim());
  if (group) params.set('group', group);
  if (includeInactive) params.set('includeInactive', '1');
  if (cursor) params.set('cursor', cursor);
  return useQuery({
    queryKey: [...nutritionKeys.foodSearch(q.trim(), group, scope, includeInactive), cursor],
    queryFn: () => api<Page<Food>>(`/foods?${params}`),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Alimentos de un plan ya guardado, para recalcular mientras se edita. */
export function useFoodsByIds(ids: readonly string[]) {
  const key = [...new Set(ids)].sort().join(',');
  return useQuery({
    queryKey: nutritionKeys.foodsByIds(key),
    queryFn: () => api<Page<Food>>(`/foods?ids=${key}&includeInactive=1`).then((p) => p.items),
    enabled: key.length > 0,
    staleTime: 60_000,
  });
}

export function useMealPlans(clientId: string) {
  return useQuery({ queryKey: nutritionKeys.plans(clientId), queryFn: () => api<MealPlanSummary[]>(`/clients/${clientId}/meal-plans`) });
}

export function useMealPlan(clientId: string, id: string | null) {
  return useQuery({
    queryKey: nutritionKeys.plan(clientId, id ?? ''),
    queryFn: () => api<MealPlan>(`/clients/${clientId}/meal-plans/${id}`),
    enabled: !!id,
  });
}

export function useTemplates(archived = false) {
  return useQuery({
    queryKey: nutritionKeys.templates(archived),
    queryFn: () => api<MealPlanSummary[]>(`/meal-plan-templates${archived ? '?archived=1' : ''}`),
  });
}

export function useTemplate(id: string | null) {
  return useQuery({ queryKey: nutritionKeys.template(id ?? ''), queryFn: () => api<MealPlan>(`/meal-plan-templates/${id}`), enabled: !!id });
}
