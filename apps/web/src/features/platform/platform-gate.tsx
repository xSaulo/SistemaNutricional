import type { PlatformInfo } from '@sn/shared';
import { useQuery } from '@tanstack/react-query';
import { FullPageMessage } from '@/components/full-page-message';
import { api } from '@/lib/api';
import { OrganizationNotFound } from '@/pages/organization-not-found';
import { SignupPage } from '@/pages/signup';

/**
 * Dirección sin organización: en la dirección de la plataforma se muestra el
 * registro con la prueba gratis; en cualquier otra, el aviso de que no existe.
 */
export function PlatformGate() {
  const info = useQuery({ queryKey: ['platform-info'], queryFn: () => api<PlatformInfo>('/public/platform'), staleTime: Infinity });
  if (info.isPending) return <FullPageMessage title="Cargando…" />;
  if (info.data?.signupOpen) return <SignupPage />;
  return <OrganizationNotFound />;
}
