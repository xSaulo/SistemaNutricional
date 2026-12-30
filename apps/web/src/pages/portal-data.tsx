import { ExportsCard, RequestsCard } from '@/features/privacy/privacy-parts';
import { PortalHeader } from '@/components/portal-header';
import { ShieldCheck } from 'lucide-react';

/** «Mis datos»: descargar todo y hacer solicitudes sobre los datos personales. */
export function PortalDataPage() {
  return (
    <div className="space-y-4">
      <PortalHeader icon={ShieldCheck} tone="bg-muted text-muted-foreground" title="Mis datos" description="Tus datos son tuyos: podés descargarlos y pedirnos cambios cuando querás." />
      <ExportsCard owner={{ kind: 'portal' }} />
      <RequestsCard owner={{ kind: 'portal' }} />
    </div>
  );
}
