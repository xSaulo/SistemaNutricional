import { type MetricChange, type ProgressReport, REPORT_MAX_RANGE_DAYS } from '@sn/shared';
import { lazy, Suspense, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { StatusBadge, weekLabel } from '@/features/questionnaires/answers';
import { formatDate, formatNumber } from '@/lib/format';
import type { ReportRange } from './queries';

const MetricChart = lazy(() => import('@/features/measurements/metric-chart'));
const AnswerChart = lazy(() => import('@/features/questionnaires/answer-chart'));

export const RANGE_PRESETS = [
  { days: 28, label: 'Últimas 4 semanas' },
  { days: 56, label: 'Últimas 8 semanas' },
  { days: 84, label: 'Últimas 12 semanas' },
  { days: 182, label: 'Últimos 6 meses' },
] as const;

/** Cambio con signo: «+1,2 kg», «−3,5 kg» o «Sin cambio». */
export function formatChange(value: number | null, decimals: number, unit = ''): string {
  if (value === null) return '—';
  if (value === 0) return 'Sin cambio';
  const sign = value > 0 ? '+' : '−';
  return `${sign}${formatNumber(Math.abs(value), decimals)}${unit ? ` ${unit}` : ''}`;
}

const pct = (v: number | null) => (v === null ? '—' : `${formatNumber(v, 1)} %`);
const ratio = (done: number, planned: number) => (planned > 0 ? `${done} de ${planned}` : '—');

/** Selector del rango: atajos o fechas exactas. */
export function RangePicker({ range, shown, onChange }: { range: ReportRange; shown?: { from: string; to: string }; onChange: (r: ReportRange) => void }) {
  const custom = !('days' in range);
  const [from, setFrom] = useState(custom ? range.from : '');
  const [to, setTo] = useState(custom ? range.to : '');
  const apply = (f: string, t: string) => {
    setFrom(f);
    setTo(t);
    if (f && t && f <= t) onChange({ from: f, to: t });
  };
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center print:hidden">
      <Select
        aria-label="Período del reporte"
        className="sm:w-56"
        value={custom ? 'custom' : String(range.days)}
        onChange={(e) => {
          if (e.target.value === 'custom') {
            // Arranca con las fechas del período que se estaba viendo.
            const f = from || shown?.from || '';
            const t = to || shown?.to || '';
            setFrom(f);
            setTo(t);
            onChange({ from: f, to: t });
          } else onChange({ days: Number(e.target.value) });
        }}
      >
        {RANGE_PRESETS.map((p) => (
          <option key={p.days} value={p.days}>
            {p.label}
          </option>
        ))}
        <option value="custom">Otras fechas</option>
      </Select>
      {custom && (
        <div className="flex items-center gap-2">
          <Input type="date" aria-label="Desde" className="sm:w-44" value={from} max={to || undefined} onChange={(e) => apply(e.target.value, to)} />
          <span className="text-sm text-muted-foreground">a</span>
          <Input type="date" aria-label="Hasta" className="sm:w-44" value={to} min={from || undefined} onChange={(e) => apply(from, e.target.value)} />
        </div>
      )}
      {custom && from && to && from > to && <p className="text-sm text-destructive">La fecha inicial va antes que la final.</p>}
      {custom && (!from || !to) && <p className="text-sm text-muted-foreground">Elegí las dos fechas (máximo {REPORT_MAX_RANGE_DAYS} días).</p>}
    </div>
  );
}

function MetricRow({ m }: { m: MetricChange }) {
  return (
    <tr className="border-t">
      <td className="py-2 pr-3">{m.name}</td>
      <td className="py-2 pr-3 text-right tabular-nums">
        {m.start ? `${formatNumber(m.start.value, m.decimals)} ${m.unit}` : '—'}
        {m.start && <span className="block text-xs text-muted-foreground">{formatDate(m.start.measuredAt)}</span>}
      </td>
      <td className="py-2 pr-3 text-right tabular-nums">
        {m.end ? `${formatNumber(m.end.value, m.decimals)} ${m.unit}` : '—'}
        {m.end && <span className="block text-xs text-muted-foreground">{formatDate(m.end.measuredAt)}</span>}
      </td>
      <td className="py-2 text-right font-medium tabular-nums">{formatChange(m.change, m.decimals, m.unit)}</td>
    </tr>
  );
}

function MeasurementsPart({ data }: { data: NonNullable<ProgressReport['measurements']> }) {
  const charts = data.series.filter((s) => s.points.length >= 2);
  return (
    <Card className="break-inside-avoid">
      <CardHeader>
        <CardTitle>Mediciones</CardTitle>
        <CardDescription>
          {data.sessions === 0
            ? 'No hay mediciones en este período.'
            : `${data.sessions} ${data.sessions === 1 ? 'medición' : 'mediciones'} en el período. El inicio es la última medición antes del período, o la primera dentro de él.`}
        </CardDescription>
      </CardHeader>
      {data.metrics.length > 0 && (
        <CardContent className="space-y-6">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="pb-2 pr-3 font-medium">Medida</th>
                  <th className="pb-2 pr-3 text-right font-medium">Inicio</th>
                  <th className="pb-2 pr-3 text-right font-medium">Final</th>
                  <th className="pb-2 text-right font-medium">Cambio</th>
                </tr>
              </thead>
              <tbody>
                {data.metrics.map((m) => (
                  <MetricRow key={m.code} m={m} />
                ))}
              </tbody>
            </table>
          </div>
          {charts.map((s) => {
            const metric = data.metrics.find((m) => m.code === s.code);
            if (!metric) return null;
            return (
              <div key={s.code} className="break-inside-avoid">
                <p className="mb-1 text-sm font-medium">{metric.name}</p>
                <Suspense fallback={<div className="h-64" />}>
                  <MetricChart series={s} metric={metric} />
                </Suspense>
              </div>
            );
          })}
        </CardContent>
      )}
    </Card>
  );
}

function AdherencePart({ data }: { data: NonNullable<ProgressReport['adherence']> }) {
  const t = data.totals;
  return (
    <Card className="break-inside-avoid">
      <CardHeader>
        <CardTitle>Cumplimiento</CardTitle>
        <CardDescription>
          {data.daysCounted === 0
            ? 'No hay días con algo planificado en este período.'
            : `Promedio de ${pct(data.averagePct)} en ${data.daysCounted} ${data.daysCounted === 1 ? 'día' : 'días'} con algo planificado. El día de hoy no cuenta hasta que termina.`}
        </CardDescription>
      </CardHeader>
      {data.weeks.length > 0 && (
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="pb-2 pr-3 font-medium">Semana</th>
                <th className="pb-2 pr-3 font-medium">Promedio</th>
                <th className="pb-2 pr-3 text-right font-medium">Comidas</th>
                <th className="pb-2 pr-3 text-right font-medium">Suplementos</th>
                <th className="pb-2 pr-3 text-right font-medium">Entrenamientos</th>
                <th className="pb-2 text-right font-medium">Agua</th>
              </tr>
            </thead>
            <tbody>
              {data.weeks.map((w) => (
                <tr key={w.weekStart} className="border-t">
                  <td className="py-2 pr-3 whitespace-nowrap">{formatDate(w.weekStart)}</td>
                  <td className="py-2 pr-3">
                    <div className="flex items-center gap-2">
                      <div className="h-2 w-20 overflow-hidden rounded-full bg-secondary" aria-hidden>
                        <div className="h-full rounded-full bg-primary" style={{ width: `${w.averagePct ?? 0}%` }} />
                      </div>
                      <span className="whitespace-nowrap tabular-nums">{pct(w.averagePct)}</span>
                    </div>
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">{ratio(w.mealsDone, w.mealsPlanned)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{ratio(w.supplementsDone, w.supplementsPlanned)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{ratio(w.workoutsDone, w.workoutsPlanned)}</td>
                  <td className="whitespace-nowrap py-2 text-right tabular-nums">{w.waterGoalMl > 0 ? `${formatNumber(w.waterMl / 1000, 1)} de ${formatNumber(w.waterGoalMl / 1000, 1)} L` : '—'}</td>
                </tr>
              ))}
              <tr className="border-t font-medium">
                <td className="py-2 pr-3">Total</td>
                <td className="py-2 pr-3 tabular-nums">{pct(t.averagePct)}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{ratio(t.mealsDone, t.mealsPlanned)}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{ratio(t.supplementsDone, t.supplementsPlanned)}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{ratio(t.workoutsDone, t.workoutsPlanned)}</td>
                <td className="whitespace-nowrap py-2 text-right tabular-nums">{t.waterGoalMl > 0 ? `${formatNumber(t.waterMl / 1000, 1)} de ${formatNumber(t.waterGoalMl / 1000, 1)} L` : '—'}</td>
              </tr>
            </tbody>
          </table>
        </CardContent>
      )}
    </Card>
  );
}

function QuestionnairePart({ data }: { data: NonNullable<ProgressReport['questionnaire']> }) {
  const withChart = data.questions.filter((q) => q.questionType === 'scale' && data.weeks.length >= 2);
  return (
    <Card className="break-inside-avoid">
      <CardHeader>
        <CardTitle>Cuestionario semanal</CardTitle>
        <CardDescription>
          {data.total === 0 ? 'No hay cuestionarios en este período.' : `${data.submitted} de ${data.total} semanas contestadas.`}
        </CardDescription>
      </CardHeader>
      {data.total > 0 && (
        <CardContent className="space-y-6">
          <div className="flex flex-wrap gap-2">
            {data.weeks.map((w) => (
              <span key={w.periodStart} className="inline-flex items-center gap-2 text-sm">
                {weekLabel(w.periodStart)} <StatusBadge status={w.status} />
              </span>
            ))}
          </div>
          {data.questions.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr>
                    <th className="pb-2 pr-3 font-medium">Pregunta</th>
                    <th className="pb-2 pr-3 text-right font-medium">Primera</th>
                    <th className="pb-2 pr-3 text-right font-medium">Última</th>
                    <th className="pb-2 text-right font-medium">Promedio</th>
                  </tr>
                </thead>
                <tbody>
                  {data.questions.map((q) => (
                    <tr key={q.key} className="border-t">
                      <td className="py-2 pr-3">
                        {q.prompt}
                        {q.scaleMax !== null && <span className="text-muted-foreground"> (de {q.scaleMin ?? 0} a {q.scaleMax})</span>}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">{q.first === null ? '—' : formatNumber(q.first, 1)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{q.last === null ? '—' : formatNumber(q.last, 1)}</td>
                      <td className="py-2 text-right tabular-nums">{q.average === null ? '—' : formatNumber(q.average, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {withChart.map((q) => (
            <div key={q.key} className="break-inside-avoid">
              <p className="mb-1 text-sm font-medium">{q.prompt}</p>
              <Suspense fallback={<div className="h-56" />}>
                <AnswerChart
                  label={q.prompt}
                  min={q.scaleMin ?? 0}
                  max={q.scaleMax ?? 10}
                  points={data.weeks.map((w) => ({ periodStart: w.periodStart, value: w.status === 'submitted' ? w.answers[q.key] ?? null : null }))}
                />
              </Suspense>
            </div>
          ))}
        </CardContent>
      )}
    </Card>
  );
}

/** El reporte de avance de un cliente; cada parte sale solo si quien lo ve tiene permiso. */
export function ProgressReportView({ report }: { report: ProgressReport }) {
  const nothing = !report.measurements && !report.adherence && !report.questionnaire;
  return (
    <div className="space-y-4">
      {nothing && <Card className="p-6 text-center text-muted-foreground">Tu rol no tiene acceso a las mediciones, el cumplimiento ni el cuestionario de este cliente.</Card>}
      {report.measurements && <MeasurementsPart data={report.measurements} />}
      {report.adherence && <AdherencePart data={report.adherence} />}
      {report.questionnaire && <QuestionnairePart data={report.questionnaire} />}
    </div>
  );
}

/** «Del 20 nov al 17 dic 2026». */
export function rangeLabel(report: Pick<ProgressReport, 'from' | 'to'>): string {
  return `Del ${formatDate(report.from)} al ${formatDate(report.to)}`;
}
