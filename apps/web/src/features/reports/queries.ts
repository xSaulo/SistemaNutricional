import type { ClientsReport, ProgressReport } from '@sn/shared';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Rango del reporte: días hasta hoy o fechas exactas. */
export type ReportRange = { days: number } | { from: string; to: string };

/** Un rango con fechas sin completar no se consulta (se sigue viendo el anterior). */
export function rangeReady(range: ReportRange): boolean {
  return 'days' in range || (!!range.from && !!range.to && range.from <= range.to);
}

export function rangeQuery(range: ReportRange): string {
  return 'days' in range ? `days=${range.days}` : `from=${range.from}&to=${range.to}`;
}

export function useClientProgressReport(clientId: string, range: ReportRange) {
  return useQuery({
    queryKey: ['client', clientId, 'progress-report', range],
    queryFn: () => api<ProgressReport>(`/clients/${clientId}/progress-report?${rangeQuery(range)}`),
    enabled: rangeReady(range),
    placeholderData: keepPreviousData,
  });
}

export function usePortalProgressReport(range: ReportRange) {
  return useQuery({
    queryKey: ['portal', 'progress-report', range],
    queryFn: () => api<ProgressReport>(`/portal/progress-report?${rangeQuery(range)}`),
    enabled: rangeReady(range),
    placeholderData: keepPreviousData,
  });
}

export interface ClientsReportFilters {
  q: string;
  status: string;
  mine: boolean;
  days: number;
}

export function useClientsReport(f: ClientsReportFilters, enabled = true) {
  return useInfiniteQuery({
    enabled,
    queryKey: ['reports', 'clients', f],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ status: f.status, days: String(f.days), limit: '25' });
      if (f.q) params.set('q', f.q);
      if (f.mine) params.set('mine', 'true');
      if (pageParam) params.set('cursor', pageParam);
      return api<ClientsReport>(`/reports/clients?${params}`);
    },
    getNextPageParam: (last) => last.nextCursor,
  });
}
