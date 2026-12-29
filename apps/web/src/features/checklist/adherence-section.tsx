import { addDaysIso } from '@sn/shared';
import { lazy, Suspense, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { formatNumber } from '@/lib/format';
import { useClientAdherence } from './queries';

const AdherenceChart = lazy(() => import('./adherence-chart'));

const RANGES = [
  { days: 14, label: 'Últimas 2 semanas' },
  { days: 30, label: 'Últimos 30 días' },
  { days: 90, label: 'Últimos 3 meses' },
] as const;

/**
 * Tendencia del cumplimiento del cliente, para el profesional (desde el resumen
 * por día). Tocar un día del gráfico lo abre en el seguimiento del día (D159).
 */
export function AdherenceTrend({ clientId, today, selected, onSelect }: { clientId: string; today: string; selected?: string; onSelect: (date: string) => void }) {
  const [range, setRange] = useState<number>(14);
  const from = today ? addDaysIso(today, -(range - 1)) : '';
  const report = useClientAdherence(clientId, from, today);
  const r = report.data;
  const recorded = r?.days.filter((d) => d.recorded && !d.isToday).length ?? 0;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>Cumplimiento de los últimos días</CardTitle>
          <CardDescription>Comidas, suplementos, agua y entrenamiento. Hoy cuenta cuando termina el día. Tocá un día para verlo arriba.</CardDescription>
        </div>
        <Select aria-label="Período" value={String(range)} onChange={(e) => setRange(Number(e.target.value))} className="w-auto">
          {RANGES.map((o) => (
            <option key={o.days} value={o.days}>
              {o.label}
            </option>
          ))}
        </Select>
      </CardHeader>
      <CardContent className="space-y-4">
        {report.error && <Alert>No pudimos cargar el cumplimiento.</Alert>}
        {r && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div>
                <p className="text-2xl font-semibold tabular-nums">{r.averagePct === null ? '—' : `${formatNumber(r.averagePct, 0)} %`}</p>
                <p className="text-xs text-muted-foreground">promedio de los días con plan</p>
              </div>
              <div>
                <p className="text-2xl font-semibold tabular-nums">
                  {recorded} de {r.daysCounted}
                </p>
                <p className="text-xs text-muted-foreground">días en que marcó algo</p>
              </div>
            </div>
            {r.days.some((d) => d.scorePct !== null) ? (
              <Suspense fallback={<div className="h-56" />}>
                <AdherenceChart days={r.days} selected={selected} onSelect={onSelect} />
              </Suspense>
            ) : (
              <p className="text-sm text-muted-foreground">No hubo un plan vigente en este período.</p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
