import { ExportsCard, RequestsCard } from '@/features/privacy/privacy-parts';

/** «Mis datos»: descargar todo y hacer solicitudes sobre los datos personales. */
export function PortalDataPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight">Mis datos</h1>
        <p className="text-sm text-muted-foreground">Tus datos son tuyos: podés descargarlos y pedirnos cambios cuando querás.</p>
      </div>
      <ExportsCard owner={{ kind: 'portal' }} />
      <RequestsCard owner={{ kind: 'portal' }} />
    </div>
  );
}
