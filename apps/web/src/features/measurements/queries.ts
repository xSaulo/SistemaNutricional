import type { LatestMetricValue, MeasurementSession, MetricDefinition, MetricSeries, Page } from '@sn/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export const measurementKeys = {
  all: (clientId: string) => ['client', clientId, 'measurements'] as const,
  list: (clientId: string) => ['client', clientId, 'measurements', 'list'] as const,
  latest: (clientId: string) => ['client', clientId, 'measurements', 'latest'] as const,
  series: (clientId: string, code: string, from: string | null) => ['client', clientId, 'measurements', 'series', code, from] as const,
  definitions: ['metric-definitions'] as const,
};

export function useMetricDefinitions() {
  return useQuery({
    queryKey: measurementKeys.definitions,
    queryFn: () => api<MetricDefinition[]>('/metric-definitions'),
    staleTime: 5 * 60_000,
  });
}

export function useMeasurements(clientId: string) {
  return useInfiniteQuery({
    queryKey: measurementKeys.list(clientId),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<Page<MeasurementSession>>(`/clients/${clientId}/measurements?limit=10${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useLatestMeasurements(clientId: string) {
  return useQuery({
    queryKey: measurementKeys.latest(clientId),
    queryFn: () => api<LatestMetricValue[]>(`/clients/${clientId}/measurements/latest`),
  });
}

export function useMetricSeries(clientId: string, code: string | null, from: string | null) {
  return useQuery({
    queryKey: measurementKeys.series(clientId, code ?? '', from),
    queryFn: () => api<MetricSeries[]>(`/clients/${clientId}/measurements/series?metrics=${code}${from ? `&from=${from}` : ''}`),
    enabled: !!code,
    select: (data) => data[0] ?? null,
  });
}
