import type {
  Agenda,
  AgendaOptions,
  Appointment,
  AppointmentCancel,
  AppointmentCreate,
  AppointmentPage,
  AppointmentRequest,
  AppointmentStatusInput,
  AppointmentUpdate,
  Availability,
  AvailabilityInput,
  PortalAppointmentOptions,
  Service,
  ServiceInput,
  SlotList,
} from '@sn/shared';
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

const keys = {
  all: ['appointments'] as const,
  portal: ['portal', 'appointments'] as const,
  services: ['services'] as const,
};

/** Cualquier cambio en una cita refresca la agenda, las solicitudes y las fichas. */
function useInvalidateAppointments() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: keys.all });
    void qc.invalidateQueries({ queryKey: ['client'], predicate: (q) => q.queryKey[2] === 'appointments' });
    // El paso «Próxima cita» del arranque sale de las citas.
    void qc.invalidateQueries({ queryKey: ['clients', 'onboarding'] });
  };
}

export function useAgendaOptions(enabled = true) {
  return useQuery({ queryKey: [...keys.all, 'options'], queryFn: () => api<AgendaOptions>('/appointments/options'), staleTime: 30_000, enabled });
}

export function useAgenda(from: string, to: string, membershipIds: string[], enabled = true) {
  const ids = membershipIds.join(',');
  return useQuery({
    queryKey: [...keys.all, 'agenda', from, to, ids],
    queryFn: () => api<Agenda>(`/appointments?from=${from}&to=${to}${ids ? `&membershipIds=${ids}` : ''}`),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useAppointmentRequests(enabled = true) {
  return useQuery({ queryKey: [...keys.all, 'requests'], queryFn: () => api<Appointment[]>('/appointments/requests'), enabled });
}

export function useClientAppointments(clientId: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: ['client', clientId, 'appointments'],
    enabled,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<AppointmentPage>(`/clients/${clientId}/appointments?limit=20${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useCreateAppointment() {
  const invalidate = useInvalidateAppointments();
  return useMutation({ mutationFn: (body: AppointmentCreate) => api<Appointment>('/appointments', { method: 'POST', body }), onSuccess: invalidate });
}

export function useUpdateAppointment() {
  const invalidate = useInvalidateAppointments();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: AppointmentUpdate }) => api<Appointment>(`/appointments/${id}`, { method: 'PATCH', body }),
    onSuccess: invalidate,
  });
}

export function useAppointmentStatus() {
  const invalidate = useInvalidateAppointments();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: AppointmentStatusInput }) => api<Appointment>(`/appointments/${id}/status`, { method: 'POST', body }),
    onSuccess: invalidate,
  });
}

export function useAvailability(membershipId: string | null) {
  return useQuery({
    queryKey: [...keys.all, 'availability', membershipId],
    queryFn: () => api<Availability>(`/appointments/availability/${membershipId}`),
    enabled: !!membershipId,
  });
}

export function useSaveAvailability(membershipId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AvailabilityInput) => api<Availability>(`/appointments/availability/${membershipId}`, { method: 'PUT', body }),
    onSuccess: (data) => {
      qc.setQueryData([...keys.all, 'availability', membershipId], data);
      void qc.invalidateQueries({ queryKey: [...keys.all, 'options'] });
    },
  });
}

export function useServices(enabled = true) {
  return useQuery({ queryKey: keys.services, queryFn: () => api<Service[]>('/services'), enabled });
}

export function useSaveService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string | null; body: ServiceInput }) =>
      api<Service[]>(id ? `/services/${id}` : '/services', { method: id ? 'PUT' : 'POST', body }),
    onSuccess: (data) => {
      qc.setQueryData(keys.services, data);
      void qc.invalidateQueries({ queryKey: [...keys.all, 'options'] });
    },
  });
}

// -----------------------------------------------------------------------------
// Portal
// -----------------------------------------------------------------------------

export function usePortalAppointments() {
  return useInfiniteQuery({
    queryKey: [...keys.portal, 'list'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<AppointmentPage>(`/portal/appointments?limit=20${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function usePortalAppointmentOptions() {
  return useQuery({ queryKey: [...keys.portal, 'options'], queryFn: () => api<PortalAppointmentOptions>('/portal/appointments/options') });
}

export function usePortalSlots(q: { membershipId: string; serviceId: string; from: string; to: string } | null) {
  return useQuery({
    queryKey: [...keys.portal, 'slots', q],
    queryFn: () => {
      const params = new URLSearchParams({ membershipId: q!.membershipId, from: q!.from, to: q!.to });
      if (q!.serviceId) params.set('serviceId', q!.serviceId);
      return api<SlotList>(`/portal/appointments/slots?${params}`);
    },
    enabled: !!q?.membershipId,
    placeholderData: keepPreviousData,
  });
}

export function useRequestAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AppointmentRequest) => api<Appointment>('/portal/appointments', { method: 'POST', body }),
    onSettled: () => void qc.invalidateQueries({ queryKey: keys.portal }),
  });
}

export function useCancelPortalAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: AppointmentCancel }) => api<Appointment>(`/portal/appointments/${id}/cancel`, { method: 'POST', body }),
    onSettled: () => void qc.invalidateQueries({ queryKey: keys.portal }),
  });
}
