import type { PlatformInfo } from '@sn/shared';
import { useQuery } from '@tanstack/react-query';
import { FullPageMessage } from '@/components/full-page-message';
import { api } from '@/lib/api';
import { OrganizationNotFound } from '@/pages/organization-not-found';

/**
 * Dirección sin organización. No hay registro público (D141): en la dirección
 * de la plataforma se explica cómo se entra; en cualquier otra, que no existe.
 */
export function PlatformGate() {
  const info = useQuery({ queryKey: ['platform-info'], queryFn: () => api<PlatformInfo>('/public/platform'), staleTime: Infinity });
  if (info.isPending) return <FullPageMessage title="Cargando…" />;
  if (info.data?.isPlatformHost) {
    return (
      <FullPageMessage
        title="Sistema Nutricional"
        description="Cada clínica entra por su propia dirección, por ejemplo clinica.tudominio.com. Si todavía no tenés la tuya, pedila a quien te ofreció el sistema."
      />
    );
  }
  return <OrganizationNotFound />;
}
