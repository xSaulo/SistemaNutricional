import { CLIENT_STATUS_LABELS, CLIENTS_REPORT_PERIODS, type ClientReportRow, type ClientStatus } from '@sn/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useCan } from '@/features/auth/permissions';
import { StatusBadge, weekLabel } from '@/features/questionnaires/answers';
import { formatChange } from '@/features/reports/progress-report';
import { useClientsReport } from '@/features/reports/queries';
import { formatDate, formatNumber } from '@/lib/format';
import { statusTone } from '../clients/clients-list';

const STATUS: Array<[string, string]> = [
  ['current', 'En seguimiento'],
  ['active', CLIENT_STATUS_LABELS.active],
  ['prospect', CLIENT_STATUS_LABELS.prospect],
  ['paused', CLIENT_STATUS_LABELS.paused],
  ['discharged', CLIENT_STATUS_LABELS.discharged],
  ['all', 'Todos'],
];

const PERIOD_LABELS: Record<number, string> = { 7: 'Últimos 7 días', 30: 'Últimos 30 días', 90: 'Últimos 90 días' };

function AdherenceCell({ a }: { a: NonNullable<ClientReportRow['adherence']> }) {
  if (a.daysRecorded === 0) return <span className="text-muted-foreground">Sin registros</span>;
  return (
    <>
      <span className="font-medium tabular-nums">{formatNumber(a.averagePct ?? 0, 1)} %</span>
      <span className="block text-xs text-muted-foreground">
        {a.daysRecorded} {a.daysRecorded === 1 ? 'día' : 'días'} con registro
        {a.workoutsPlanned > 0 ? ` · ${a.workoutsDone} de ${a.workoutsPlanned} entrenamientos` : ''}
      </span>
    </>
  );
}

function MeasurementCell({ m }: { m: NonNullable<ClientReportRow['measurements']> }) {
  if (!m.lastMeasuredAt) return <span className="text-muted-foreground">Sin mediciones</span>;
  return (
    <>
      {m.weight ? (
        <span className="tabular-nums">
          <span className="font-medium">{formatNumber(m.weight.value, 1)} kg</span>
          {m.weightChange !== null && <span className="text-muted-foreground"> ({formatChange(m.weightChange, 1, 'kg')})</span>}
        </span>
      ) : (
        <span className="text-muted-foreground">Sin peso</span>
      )}
      <span className="block text-xs text-muted-foreground">Última: {formatDate(m.lastMeasuredAt)}</span>
    </>
  );
}

/**
 * Resumen de los clientes para el profesional: cumplimiento, peso y
 * cuestionario de cada uno en el período. Las columnas salen según el rol.
 */
export function ReportsPage() {
  const can = useCan();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('current');
  const [mine, setMine] = useState(false);
  const [days, setDays] = useState(30);

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const report = useClientsReport({ q, status, mine, days });
  const first = report.data?.pages[0];
  const items = report.data?.pages.flatMap((p) => p.items) ?? [];
  const s = first?.sections;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reportes"
        description={
          first
            ? `Del ${formatDate(first.from)} al ${formatDate(first.to)}. El día de hoy no cuenta hasta que termina.`
            : 'Cómo van tus clientes en el período.'
        }
      />
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <Input type="search" placeholder="Buscar por nombre, número o correo" aria-label="Buscar clientes" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select aria-label="Estado" className="lg:w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
          {STATUS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        <Select aria-label="Período" className="lg:w-48" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {CLIENTS_REPORT_PERIODS.map((d) => (
            <option key={d} value={d}>
              {PERIOD_LABELS[d]}
            </option>
          ))}
        </Select>
        {can('clients.all') && (
          <label className="flex shrink-0 items-center gap-2 text-sm">
            <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
            Solo mis clientes
          </label>
        )}
      </div>

      {report.error && <Alert>{report.error.message}</Alert>}
      {report.isPending ? (
        <p className="text-muted-foreground">Cargando…</p>
      ) : items.length === 0 ? (
        <Card className="p-6 text-center text-muted-foreground">{q ? 'No hay clientes que coincidan con la búsqueda.' : 'Todavía no hay clientes aquí.'}</Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Cliente</th>
                {s?.adherence && <th className="px-4 py-3 font-medium">Cumplimiento</th>}
                {s?.measurements && <th className="px-4 py-3 font-medium">Peso</th>}
                {s?.questionnaire && <th className="px-4 py-3 font-medium">Cuestionario</th>}
              </tr>
            </thead>
            <tbody>
              {items.map((row) => (
                <tr key={row.client.id} className="border-t align-top">
                  <td className="px-4 py-3">
                    <Link to={`/app/clientes/${row.client.id}?seccion=avance`} className="font-medium hover:underline">
                      {row.client.lastName}, {row.client.firstName}
                    </Link>
                    <span className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                      N.º {row.client.code}
                      <Badge tone={statusTone(row.client.status as ClientStatus)}>{CLIENT_STATUS_LABELS[row.client.status]}</Badge>
                    </span>
                  </td>
                  {s?.adherence && <td className="px-4 py-3">{row.adherence && <AdherenceCell a={row.adherence} />}</td>}
                  {s?.measurements && <td className="px-4 py-3">{row.measurements && <MeasurementCell m={row.measurements} />}</td>}
                  {s?.questionnaire && (
                    <td className="px-4 py-3">
                      {row.questionnaire ? (
                        <>
                          <span className="flex flex-wrap items-center gap-2">
                            <StatusBadge status={row.questionnaire.status} />
                            {row.questionnaire.toReview && <Badge tone="accent">Por revisar</Badge>}
                          </span>
                          <span className="block text-xs text-muted-foreground">{weekLabel(row.questionnaire.periodStart)}</span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">Sin cuestionario</span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {report.hasNextPage && (
        <div className="text-center">
          <Button variant="outline" disabled={report.isFetchingNextPage} onClick={() => report.fetchNextPage()}>
            {report.isFetchingNextPage ? 'Cargando…' : 'Cargar más'}
          </Button>
        </div>
      )}
    </div>
  );
}
