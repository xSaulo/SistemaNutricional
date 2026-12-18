import { useState } from 'react';
import { Link } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { formatDateTime } from '@/lib/format';
import { ProgressReportView, RangePicker, rangeLabel } from './progress-report';
import { type ReportRange, useClientProgressReport } from './queries';
import { Loading } from '@/components/loading';

export const printProgressPath = (clientId: string, from: string, to: string) => `/imprimir/clientes/${clientId}/avance?desde=${from}&hasta=${to}`;

/** Pestaña «Avance» de la ficha: el reporte del cliente en un período, con botón para imprimirlo. */
export function ProgressSection({ clientId }: { clientId: string }) {
  const [range, setRange] = useState<ReportRange>({ days: 28 });
  const report = useClientProgressReport(clientId, range);
  const r = report.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <RangePicker range={range} shown={r} onChange={setRange} />
        {r && (
          <Link to={printProgressPath(clientId, r.from, r.to)} target="_blank" rel="noopener" className={buttonVariants({ variant: 'outline' })}>
            Imprimir o PDF
          </Link>
        )}
      </div>
      {report.error && <Alert>{report.error.message}</Alert>}
      {report.isPending && !r ? (
        <Loading />
      ) : (
        r && (
          <>
            <p className="text-sm text-muted-foreground">
              {rangeLabel(r)} · al {formatDateTime(r.generatedAt)}
            </p>
            <ProgressReportView report={r} />
          </>
        )
      )}
    </div>
  );
}
