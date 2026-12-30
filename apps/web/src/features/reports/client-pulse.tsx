import type { ProgressReport } from '@sn/shared';
import { ArrowDownRight, ArrowUpRight, ClipboardCheck, type LucideIcon, Minus, Scale, Target } from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { useClientProgressReport } from './queries';

/** Días que mira el resumen de la ficha. */
const PULSE_DAYS = 30;

/**
 * Tres cifras vivas arriba del Resumen de la ficha (D168): el peso y cuánto
 * cambió, el cumplimiento de las últimas semanas y el cuestionario. Salen del
 * reporte de avance de 30 días (una sola consulta) y cada una lleva a su sección.
 * Una parte sin permiso o sin datos no se muestra.
 */
export function ClientPulse({ clientId, onOpen }: { clientId: string; onOpen: (section: string) => void }) {
  const report = useClientProgressReport(clientId, { days: PULSE_DAYS });
  const r = report.data;
  if (report.isPending) {
    return (
      <div className="grid gap-3 sm:grid-cols-3" aria-hidden>
        {[0, 1, 2].map((i) => (
          <div key={i} className="skeleton h-32 rounded-xl" />
        ))}
      </div>
    );
  }
  if (!r) return null;
  const tiles = [weightTile(r), adherenceTile(r), questionnaireTile(r)].filter((t): t is Tile => !!t);
  if (!tiles.length) return null;
  return (
    <section aria-label={`Cómo va en los últimos ${PULSE_DAYS} días`} className="stagger grid gap-3 sm:grid-cols-3">
      {tiles.map((t) => (
        <button
          key={t.key}
          type="button"
          onClick={() => onOpen(t.section)}
          className="group flex min-h-32 flex-col justify-between gap-3 rounded-xl border bg-card p-4 text-left shadow-[0_1px_2px_rgb(16_24_40/0.04)] transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="flex items-center gap-2">
            <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg', t.tone)}>
              <t.icon aria-hidden className="size-4" />
            </span>
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-muted-foreground">{t.label}</span>
            <ArrowUpRight aria-hidden className="size-4 text-muted-foreground transition-colors group-hover:text-primary" />
          </div>
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="font-display text-2xl font-bold tracking-tight tabular-nums">{t.value}</p>
              <p className={cn('flex items-center gap-1 text-xs', t.hintTone ?? 'text-muted-foreground')}>{t.hint}</p>
            </div>
            {t.chart}
          </div>
        </button>
      ))}
    </section>
  );
}

interface Tile {
  key: string;
  section: string;
  label: string;
  icon: LucideIcon;
  tone: string;
  value: string;
  hint: React.ReactNode;
  hintTone?: string;
  chart?: React.ReactNode;
}

function weightTile(r: ProgressReport): Tile | null {
  const m = r.measurements;
  const weight = m?.metrics.find((x) => x.code === 'weight');
  if (!m || !weight?.end) return null;
  const points = m.series.find((s) => s.code === 'weight')?.points ?? [];
  const change = weight.change;
  const Trend = change == null || Math.abs(change) < 0.05 ? Minus : change < 0 ? ArrowDownRight : ArrowUpRight;
  return {
    key: 'weight',
    section: 'mediciones',
    label: 'Peso',
    icon: Scale,
    tone: 'bg-info-soft text-info-soft-foreground',
    value: `${formatNumber(weight.end.value, weight.decimals)} ${weight.unit}`,
    hint:
      change == null ? (
        'Sin otra medición en 30 días'
      ) : (
        <>
          <Trend aria-hidden className="size-3.5" />
          {change > 0 ? '+' : ''}
          {formatNumber(change, weight.decimals)} {weight.unit} en 30 días
        </>
      ),
    chart: points.length > 1 ? <Sparkline values={points.map((p) => p.value)} /> : undefined,
  };
}

function adherenceTile(r: ProgressReport): Tile | null {
  const a = r.adherence;
  if (!a) return null;
  const weeks = a.weeks.filter((w) => w.days > 0).slice(-5);
  const avg = a.averagePct;
  return {
    key: 'adherence',
    section: 'dia',
    label: 'Cumplimiento',
    icon: Target,
    tone: 'bg-secondary text-secondary-foreground',
    value: avg == null ? '—' : `${Math.round(avg)} %`,
    hint: avg == null ? 'Sin días con plan en 30 días' : `Promedio de ${a.daysCounted} ${a.daysCounted === 1 ? 'día' : 'días'}`,
    hintTone: avg != null && avg < 60 ? 'text-attention-soft-foreground' : undefined,
    chart: weeks.length > 1 ? <WeekBars values={weeks.map((w) => w.averagePct)} /> : undefined,
  };
}

function questionnaireTile(r: ProgressReport): Tile | null {
  const q = r.questionnaire;
  if (!q || q.total === 0) return null;
  return {
    key: 'questionnaire',
    section: 'cuestionario',
    label: 'Cuestionario semanal',
    icon: ClipboardCheck,
    tone: 'bg-violet-soft text-violet-soft-foreground',
    value: `${q.submitted} de ${q.total}`,
    hint: q.submitted === q.total ? 'Contestó todas las semanas' : 'Semanas contestadas',
    chart: (
      <div className="flex items-end gap-1" aria-hidden>
        {q.weeks.slice(-6).map((w) => (
          <span key={w.periodStart} className={cn('h-6 w-2 rounded-full', w.status === 'submitted' ? 'bg-primary' : 'bg-muted')} />
        ))}
      </div>
    ),
  };
}

/** Línea chica con la tendencia; sin ejes, solo la forma. */
function Sparkline({ values }: { values: number[] }) {
  const w = 72;
  const h = 32;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - 3 - ((v - min) / span) * (h - 6)] as const);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1]!;
  return (
    <svg aria-hidden width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="shrink-0 overflow-visible text-primary">
      <path d={d} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r={3} fill="currentColor" />
    </svg>
  );
}

/** Barras por semana (0 a 100 %). */
function WeekBars({ values }: { values: (number | null)[] }) {
  return (
    <div className="flex h-8 shrink-0 items-end gap-1" aria-hidden>
      {values.map((v, i) => (
        <span
          key={i}
          className={cn('w-2.5 rounded-sm', v == null ? 'bg-muted' : v < 60 ? 'bg-attention/70' : 'bg-primary')}
          style={{ height: `${Math.max(12, v ?? 12)}%` }}
        />
      ))}
    </div>
  );
}
