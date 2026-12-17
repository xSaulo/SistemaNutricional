import {
  DEVICE_REPORT_METRICS,
  DEVICE_REPORT_STATUSES,
  type DeviceReport,
  deviceReportConfirmSchema,
  type DeviceReportPage,
  type MetricDefinition,
} from '@sn/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { api, fieldErrorsOf } from '@/lib/api';
import { formatDateTime, fromLocalInput, toLocalInput } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { measurementKeys } from './queries';

const reportsKey = (clientId: string) => ['client', clientId, 'device-reports'] as const;

function useDeviceReports(clientId: string) {
  return useInfiniteQuery({
    queryKey: reportsKey(clientId),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<DeviceReportPage>(`/clients/${clientId}/device-reports${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ''}`),
    getNextPageParam: (last) => last.nextCursor,
  });
}

const fileUrl = (clientId: string, id: string) => `/api/clients/${clientId}/device-reports/${id}/file`;

/** El tipo lo decide la extensión: en Windows el navegador suele mandar un CSV como hoja de Excel. */
function asUpload(file: File): Blob | null {
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf')) return new Blob([file], { type: 'application/pdf' });
  if (name.endsWith('.csv')) return new Blob([file], { type: 'text/csv' });
  return null;
}

/** Reportes de InBody: se sube el PDF o el CSV, se revisa lo leído y se guarda como medición. */
export function DeviceReportsCard({ clientId, editable, byCode }: { clientId: string; editable: boolean; byCode: Map<string, MetricDefinition> }) {
  const qc = useQueryClient();
  const reports = useDeviceReports(clientId);
  const input = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const upload = useMutation({
    mutationFn: (file: File) => {
      const blob = asUpload(file);
      if (!blob) throw new Error('Subí el PDF de la hoja de resultados de InBody o el CSV que exporta LookinBody.');
      return api<DeviceReport>(`/clients/${clientId}/device-reports?name=${encodeURIComponent(file.name.slice(0, 200))}`, { method: 'POST', raw: blob });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: reportsKey(clientId) }),
    onError: (e) => setUploadError(e.message),
  });

  const items = reports.data?.pages.flatMap((p) => p.items) ?? [];
  const pending = items.filter((r) => r.status === 'needs_review');
  const done = items.filter((r) => r.status !== 'needs_review');
  if (!editable && items.length === 0) return null;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-base">Reportes de InBody</CardTitle>
        {editable && (
          <>
            <input
              ref={input}
              type="file"
              accept=".pdf,.csv,application/pdf,text/csv"
              className="sr-only"
              aria-label="Archivo de InBody"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setUploadError(null);
                upload.mutate(file);
              }}
            />
            <Button variant="outline" size="sm" disabled={upload.isPending} onClick={() => input.current?.click()}>
              {upload.isPending ? 'Leyendo…' : 'Subir PDF o CSV'}
            </Button>
          </>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {editable && items.length === 0 && !reports.isPending && (
          <p className="text-sm text-muted-foreground">
            Subí la hoja de resultados en PDF o el CSV que exporta LookinBody. Los valores se leen solos y los revisás antes de guardarlos.
          </p>
        )}
        {uploadError && <Alert>{uploadError}</Alert>}
        {reports.error && <Alert>{reports.error.message}</Alert>}
        {pending.map((r) => (
          <ReviewForm key={r.id} clientId={clientId} report={r} byCode={byCode} editable={editable} />
        ))}
        {done.length > 0 && (
          <ul className="divide-y text-sm">
            {done.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  {formatDateTime(r.measuredAt ?? r.createdAt)}
                  {r.originalName ? <span className="text-muted-foreground"> · {r.originalName}</span> : null}
                </span>
                <span className="flex items-center gap-3">
                  <Badge tone={r.status === 'confirmed' ? 'primary' : 'neutral'}>{DEVICE_REPORT_STATUSES[r.status]}</Badge>
                  <a className="text-primary underline-offset-4 hover:underline" href={fileUrl(clientId, r.id)} target="_blank" rel="noreferrer">
                    Ver archivo
                  </a>
                </span>
              </li>
            ))}
          </ul>
        )}
        {reports.hasNextPage && (
          <Button variant="outline" size="sm" disabled={reports.isFetchingNextPage} onClick={() => reports.fetchNextPage()}>
            Ver más
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function ReviewForm({ clientId, report, byCode, editable }: { clientId: string; report: DeviceReport; byCode: Map<string, MetricDefinition>; editable: boolean }) {
  const qc = useQueryClient();
  const extracted = report.extracted ?? { values: {}, measuredAtLocal: null, warnings: [] };
  const [measuredAt, setMeasuredAt] = useState(extracted.measuredAtLocal ?? toLocalInput(new Date(report.createdAt)));
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(DEVICE_REPORT_METRICS.map((code) => [code, extracted.values[code] !== undefined ? String(extracted.values[code]) : ''])),
  );
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const done = () => {
    void qc.invalidateQueries({ queryKey: reportsKey(clientId) });
    void qc.invalidateQueries({ queryKey: measurementKeys.all(clientId) });
  };
  const confirm = useMutation({
    mutationFn: (body: unknown) => api<DeviceReport>(`/clients/${clientId}/device-reports/${report.id}/confirm`, { method: 'POST', body }),
    onSuccess: done,
    onError: (e) => setErrors({ ...fieldErrorsOf(e), form: e.message }),
  });
  const discard = useMutation({
    mutationFn: () => api<DeviceReport>(`/clients/${clientId}/device-reports/${report.id}/discard`, { method: 'POST' }),
    onSuccess: done,
    onError: (e) => setErrors({ form: e.message }),
  });

  const submit = () => {
    const body = { measuredAt: fromLocalInput(measuredAt), notes, values };
    const parsed = deviceReportConfirmSchema.safeParse(body);
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    confirm.mutate(body);
  };

  return (
    <div className="space-y-4 rounded-md border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">
          Por revisar · subido el {formatDateTime(report.createdAt)}
          {report.uploadedByName ? ` por ${report.uploadedByName}` : ''}
        </p>
        <a className="text-sm text-primary underline-offset-4 hover:underline" href={fileUrl(clientId, report.id)} target="_blank" rel="noreferrer">
          Ver el reporte
        </a>
      </div>
      <p className="text-sm text-muted-foreground">
        Compará cada valor con el reporte antes de guardarlo. Los vacíos no se guardan; el IMC y la masa grasa se calculan solos.
      </p>
      {extracted.warnings.length > 0 && (
        <Alert tone="info">
          <ul className="list-disc space-y-1 pl-5">
            {extracted.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Alert>
      )}
      <fieldset disabled={!editable} className="space-y-4">
        <FormField id={`dr-at-${report.id}`} label="Fecha y hora de la medición" error={errors.measuredAt}>
          <Input id={`dr-at-${report.id}`} type="datetime-local" value={measuredAt} onChange={(e) => setMeasuredAt(e.target.value)} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {DEVICE_REPORT_METRICS.map((code) => {
            const def = byCode.get(code);
            const id = `dr-${report.id}-${code}`;
            return (
              <FormField key={code} id={id} label={def ? `${def.name}${def.unit ? ` (${def.unit})` : ''}` : code} error={errors[`values.${code}`]}>
                <Input id={id} inputMode="decimal" value={values[code] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [code]: e.target.value }))} />
              </FormField>
            );
          })}
        </div>
        <FormField id={`dr-notes-${report.id}`} label="Nota (opcional)" error={errors.notes}>
          <Textarea id={`dr-notes-${report.id}`} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </FormField>
      </fieldset>
      {(errors.form || errors.values) && <Alert>{errors.values ?? errors.form}</Alert>}
      {editable && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={discard.isPending || confirm.isPending} onClick={() => discard.mutate()}>
            Descartar
          </Button>
          <Button disabled={confirm.isPending || discard.isPending} onClick={submit}>
            {confirm.isPending ? 'Guardando…' : 'Guardar en mediciones'}
          </Button>
        </div>
      )}
    </div>
  );
}
