import type { MetricDefinition, MetricSeries } from '@sn/shared';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatDate, formatNumber } from '@/lib/format';

const shortDate = new Intl.DateTimeFormat('es-CR', { day: 'numeric', month: 'short' });

/**
 * Evolución de una métrica: una sola línea con el color de la marca, puntos
 * visibles y la cuadrícula en segundo plano. Se carga aparte para no pesar
 * en el resto de la aplicación.
 */
export default function MetricChart({ series, metric }: { series: MetricSeries; metric: Pick<MetricDefinition, 'name' | 'unit' | 'decimals'> }) {
  const data = series.points.map((p) => ({ t: new Date(p.measuredAt).getTime(), value: p.value, iso: p.measuredAt }));
  const fmt = (v: number) => formatNumber(v, metric.decimals);
  return (
    <div className="h-64 w-full" role="img" aria-label={`Evolución de ${metric.name}`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 12, right: 16, bottom: 4, left: 4 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={['dataMin', 'dataMax']}
            padding={{ left: 16, right: 16 }}
            tickFormatter={(t: number) => shortDate.format(new Date(t))}
            tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
            tickLine={false}
            axisLine={{ stroke: 'var(--border)' }}
            minTickGap={24}
          />
          <YAxis
            domain={['auto', 'auto']}
            tickFormatter={fmt}
            tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={48}
          />
          <Tooltip
            cursor={{ stroke: 'var(--muted-foreground)', strokeDasharray: '3 3' }}
            content={({ active, payload }) => {
              const p = active && payload?.[0]?.payload;
              if (!p) return null;
              return (
                <div className="rounded-md border bg-card px-3 py-2 text-sm shadow-sm">
                  <p className="text-muted-foreground">{formatDate(p.iso)}</p>
                  <p className="font-medium">
                    {fmt(p.value)} {metric.unit}
                  </p>
                </div>
              );
            }}
          />
          <Line
            type="monotone"
            dataKey="value"
            stroke="var(--primary)"
            strokeWidth={2}
            dot={{ r: 4, fill: 'var(--primary)', stroke: 'var(--card)', strokeWidth: 2 }}
            activeDot={{ r: 6, fill: 'var(--primary)', stroke: 'var(--card)', strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
