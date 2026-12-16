import type { SessionInfo, SessionKind } from '@sn/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';

export const SESSION_KEY = ['session'] as const;

/** Sesión actual; null si no hay sesión. */
export function useSession() {
  return useQuery({
    queryKey: SESSION_KEY,
    queryFn: async () => {
      try {
        return await api<SessionInfo>('/auth/me');
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}

/** Pantalla de inicio según el perfil. */
export function homeFor(kind: SessionKind): string {
  return kind === 'client' ? '/portal' : '/app';
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST' }),
    onSettled: () => {
      qc.setQueryData(SESSION_KEY, null);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'public-organization' && q.queryKey[0] !== 'session' });
    },
  });
}

export function useSwitchProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (kind: SessionKind) => api<SessionInfo>('/auth/switch-profile', { method: 'POST', body: { kind } }),
    onSuccess: (info) => qc.setQueryData(SESSION_KEY, info),
  });
}
