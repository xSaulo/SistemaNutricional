import type { AdherenceDay } from '@sn/shared';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatDate, formatNumber } from '@/lib/format';

const shortDate = new Intl.DateTimeFormat('es-CR', { day: 'numeric', month: 'short' });

/**
 * Cumplimiento por día: una barra por día con el color de la marca, de 0 a
 * 100 %. Los días sin plan quedan vacíos y hoy (que no ha terminado) va más
 * claro. Al tocar una barra se abre ese día. Se carga aparte para no pesar en
 * el resto de la aplicación.
 */
export default function AdherenceChart({ days, selected, onSelect }: { days: AdherenceDay[]; selected?: string; onSelect?: (day: string) => void }) {
  const data = days.map((d) => ({ ...d, value: d.scorePct ?? 0, label: shortDate.format(new Date(`${d.day}T12:00:00`)) }));
  return (
    <div className="h-56 w-full" role="img" aria-label="Cumplimiento diario">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 4, left: 4 }} barCategoryGap={2}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey="label"
            tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
            tickLine={false}
            axisLine={{ stroke: 'var(--border)' }}
            minTickGap={16}
            interval="preserveStartEnd"
          />
          <YAxis
            domain={[0, 100]}
            ticks={[0, 50, 100]}
            tickFormatter={(v: number) => `${v} %`}
            tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={44}
          />
          <Tooltip
            cursor={{ fill: 'var(--muted)', opacity: 0.6 }}
            content={({ active, payload }) => {
              const p = active && (payload?.[0]?.payload as (AdherenceDay & { value: number }) | undefined);
              if (!p) return null;
              return (
                <div className="rounded-md border bg-card px-3 py-2 text-sm shadow-sm">
                  <p className="text-muted-foreground">
                    {formatDate(p.day)}
                    {p.isToday ? ' · hoy, en curso' : ''}
                  </p>
                  {p.scorePct === null ? (
                    <p>Sin plan ese día</p>
                  ) : (
                    <>
                      <p className="font-medium">{formatNumber(p.scorePct, 0)} % de cumplimiento</p>
                      {p.mealsPlanned > 0 && (
                        <p>
                          {p.mealsDone} de {p.mealsPlanned} comidas
                        </p>
                      )}
                      {p.workoutsPlanned > 0 && (
                        <p>
                          {Math.min(p.workoutsDone, p.workoutsPlanned)} de {p.workoutsPlanned} entrenamientos
                        </p>
                      )}
                      {!p.recorded && <p className="text-muted-foreground">No marcó nada</p>}
                    </>
                  )}
                </div>
              );
            }}
          />
          <Bar
            dataKey="value"
            radius={[4, 4, 0, 0]}
            isAnimationActive={false}
            onClick={(d: { payload?: AdherenceDay }) => d.payload && onSelect?.(d.payload.day)}
            className={onSelect ? 'cursor-pointer' : undefined}
          >
            {data.map((d) => (
              <Cell
                key={d.day}
                fill="var(--primary)"
                fillOpacity={d.isToday ? 0.45 : 1}
                stroke={d.day === selected ? 'var(--foreground)' : 'none'}
                strokeWidth={d.day === selected ? 2 : 0}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
