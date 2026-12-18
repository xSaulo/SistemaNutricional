import type { BillingOverview, ReportPaymentInput } from '@sn/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

const KEY = ['billing'] as const;

export function useBilling() {
  return useQuery({ queryKey: KEY, queryFn: () => api<BillingOverview>('/billing') });
}

export function useChoosePlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (planCode: string) => api<BillingOverview>('/billing/plan', { method: 'POST', body: { planCode } }),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}

export function useReportPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ invoiceId, body }: { invoiceId: string; body: ReportPaymentInput }) =>
      api<BillingOverview>(`/billing/invoices/${invoiceId}/payments`, { method: 'POST', body }),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}
