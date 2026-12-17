import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatDate } from '@/lib/format';

const shortDate = new Intl.DateTimeFormat('es-CR', { day: 'numeric', month: 'short' });

export interface AnswerPoint {
  periodStart: string;
  value: number | null;
}

/**
 * Evolución semanal de una pregunta de escala: una línea con el color de la
 * marca. Las semanas sin respuesta quedan como un hueco. Se carga aparte.
 */
export default function AnswerChart({ points, label, min, max }: { points: AnswerPoint[]; label: string; min: number; max: number }) {
  const data = points.map((p) => ({ week: p.periodStart, value: p.value }));
  return (
    <div className="h-56 w-full" role="img" aria-label={`Evolución semanal: ${label}`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 12, right: 16, bottom: 4, left: 4 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey="week"
            tickFormatter={(w: string) => shortDate.format(new Date(`${w}T12:00:00`))}
            tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
            tickLine={false}
            axisLine={{ stroke: 'var(--border)' }}
            minTickGap={16}
          />
          <YAxis
            domain={[min, max]}
            allowDecimals={false}
            tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={32}
          />
          <Tooltip
            cursor={{ stroke: 'var(--muted-foreground)', strokeDasharray: '3 3' }}
            content={({ active, payload }) => {
              const p = active && payload?.[0]?.payload;
              if (!p) return null;
              return (
                <div className="rounded-md border bg-card px-3 py-2 text-sm shadow-sm">
                  <p className="text-muted-foreground">Semana del {formatDate(p.week)}</p>
                  <p className="font-medium">{p.value == null ? 'Sin respuesta' : `${p.value} de ${max}`}</p>
                </div>
              );
            }}
          />
          <Line
            type="monotone"
            dataKey="value"
            stroke="var(--primary)"
            strokeWidth={2}
            connectNulls={false}
            dot={{ r: 4, fill: 'var(--primary)', stroke: 'var(--card)', strokeWidth: 2 }}
            activeDot={{ r: 6, fill: 'var(--primary)', stroke: 'var(--card)', strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
