import { useEffect } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { OrganizationLogo, useOrganization } from '@/features/organization/organization';
import { ProgressReportView, rangeLabel } from '@/features/reports/progress-report';
import { useClientProgressReport } from '@/features/reports/queries';
import { formatDate } from '@/lib/format';
import { Loading } from '@/components/loading';

/**
 * Reporte de avance para imprimir o guardar como PDF desde el navegador,
 * fuera del marco del panel, como la hoja del plan alimenticio.
 */
export function PrintProgressReportPage() {
  const { clientId = '' } = useParams();
  const [params] = useSearchParams();
  const from = params.get('desde') ?? '';
  const to = params.get('hasta') ?? '';
  const org = useOrganization();
  const report = useClientProgressReport(clientId, from && to ? { from, to } : { days: 28 });
  const r = report.data;
  const name = r ? `${r.client.firstName} ${r.client.lastName}` : '';

  useEffect(() => {
    if (r) document.title = `Reporte de avance · ${name}`;
  }, [r, name]);

  if (report.isPending) return <Loading className="p-8" />;
  if (report.error || !r) return <Alert className="m-8">{report.error?.message ?? 'No encontramos el reporte.'}</Alert>;
  return (
    <div className="mx-auto max-w-4xl space-y-5 p-6 print:max-w-none print:p-0">
      <div className="flex justify-end gap-2 print:hidden">
        <Button variant="outline" onClick={() => window.close()}>
          Cerrar
        </Button>
        <Button onClick={() => window.print()}>Imprimir o guardar PDF</Button>
      </div>
      <p className="text-sm text-muted-foreground print:hidden">Para guardarlo como PDF, elegí «Guardar como PDF» en el destino de la impresión.</p>
      <header className="flex items-center gap-4 border-b pb-4">
        <OrganizationLogo className="size-14" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{org.branding.displayName ?? org.name}</p>
          <h1 className="text-xl font-bold">Reporte de avance</h1>
          <p>{name}</p>
        </div>
        <p className="text-right text-xs text-muted-foreground">
          {rangeLabel(r)}
          <br />
          Generado el {formatDate(r.generatedAt)}
        </p>
      </header>
      <ProgressReportView report={r} />
    </div>
  );
}
