import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { ProgressReportView, RangePicker, rangeLabel } from '@/features/reports/progress-report';
import { type ReportRange, usePortalProgressReport } from '@/features/reports/queries';
import { Loading } from '@/components/loading';

/** «Mi avance» en el portal: el mismo reporte que ve el profesional, completo. */
export function PortalProgressPage() {
  const [range, setRange] = useState<ReportRange>({ days: 28 });
  const report = usePortalProgressReport(range);
  const r = report.data;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Mi avance</h1>
        <p className="text-sm text-muted-foreground">Cómo vas con tus medidas, tu plan y tus cuestionarios.</p>
      </div>
      <RangePicker range={range} shown={r} onChange={setRange} />
      {report.error && <Alert>{report.error.message}</Alert>}
      {report.isPending && !r ? (
        <Loading />
      ) : (
        r && (
          <>
            <p className="text-sm text-muted-foreground">{rangeLabel(r)}</p>
            <ProgressReportView report={r} />
          </>
        )
      )}
    </div>
  );
}
