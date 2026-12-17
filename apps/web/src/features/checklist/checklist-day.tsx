import { addDaysIso, type ChecklistDay, type ChecklistMeal, type ChecklistSupplement, MEAL_TYPES, WATER_STEP_ML } from '@sn/shared';
import { Check, ChevronLeft, ChevronRight, Droplet, X } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { exchangesLabel, itemLabel } from '@/features/nutrition/plan-view';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDate, formatNumber } from '@/lib/format';
import type { ChecklistAction } from './queries';

const weekdayFmt = new Intl.DateTimeFormat('es-CR', { weekday: 'long', day: 'numeric', month: 'long' });
const timeFmt = new Intl.DateTimeFormat('es-CR', { hour: 'numeric', minute: '2-digit' });

/** "Hoy", "Ayer" o "lunes 14 de diciembre". */
export function dayLabel(date: string, today: string): string {
  if (date === today) return 'Hoy';
  if (date === addDaysIso(today, -1)) return 'Ayer';
  if (date === addDaysIso(today, 1)) return 'Mañana';
  return weekdayFmt.format(new Date(`${date}T12:00:00`));
}

/** Flechas para moverse entre días, con el día en el medio. */
export function DayNav({ date, today, onChange, maxDate }: { date: string; today: string; onChange: (d: string) => void; maxDate?: string }) {
  const atMax = maxDate ? date >= maxDate : false;
  return (
    <div className="flex items-center justify-between gap-2">
      <Button variant="ghost" size="icon" aria-label="Día anterior" onClick={() => onChange(addDaysIso(date, -1))}>
        <ChevronLeft className="size-5" />
      </Button>
      <div className="text-center">
        <p className="font-medium first-letter:uppercase">{dayLabel(date, today)}</p>
        {date !== today && (
          <button type="button" className="text-xs text-primary underline-offset-2 hover:underline" onClick={() => onChange(today)}>
            Volver a hoy
          </button>
        )}
      </div>
      <Button variant="ghost" size="icon" aria-label="Día siguiente" disabled={atMax} onClick={() => onChange(addDaysIso(date, 1))}>
        <ChevronRight className="size-5" />
      </Button>
    </div>
  );
}

/** Barra de avance con el color de la marca. */
export function ProgressBar({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div
      className="h-2 w-full overflow-hidden rounded-full bg-muted"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
    >
      <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
    </div>
  );
}

function DaySummary({ day }: { day: ChecklistDay }) {
  const s = day.summary;
  return (
    <Card>
      <CardContent className="flex items-center gap-4 pt-6">
        <div className="text-center">
          <p className="text-3xl font-semibold tabular-nums">{s.scorePct === null ? '—' : `${formatNumber(s.scorePct, 0)} %`}</p>
          <p className="text-xs text-muted-foreground">cumplimiento</p>
        </div>
        <div className="min-w-0 flex-1 space-y-1 text-sm">
          {s.mealsPlanned > 0 && (
            <p>
              {s.mealsDone} de {s.mealsPlanned} comidas
            </p>
          )}
          {s.supplementsPlanned > 0 && (
            <p>
              {s.supplementsDone} de {s.supplementsPlanned} suplementos
            </p>
          )}
          {s.workoutsPlanned > 0 && (
            <p>
              {Math.min(s.workoutsDone, s.workoutsPlanned)} de {s.workoutsPlanned} {s.workoutsPlanned === 1 ? 'entrenamiento' : 'entrenamientos'}
            </p>
          )}
          {(s.waterGoalMl > 0 || s.waterMl > 0) && (
            <p>
              {formatNumber(s.waterMl / 1000, 2)} {s.waterGoalMl > 0 ? `de ${formatNumber(s.waterGoalMl / 1000, 1)} ` : ''}litros de agua
            </p>
          )}
          <ProgressBar value={s.scorePct ?? 0} max={100} label="Cumplimiento del día" />
        </div>
      </CardContent>
    </Card>
  );
}

function StatusBadge({ status }: { status: 'done' | 'skipped' }) {
  return status === 'done' ? <Badge tone="primary">Cumplido</Badge> : <Badge>No lo cumplí</Badge>;
}

function MealCard({
  meal,
  date,
  editable,
  busy,
  onAction,
}: {
  meal: ChecklistMeal;
  date: string;
  editable: boolean;
  busy: boolean;
  onAction?: (a: ChecklistAction) => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const chosen = meal.entry?.optionId ? meal.options.find((o) => o.id === meal.entry!.optionId) : null;
  const mark = (status: 'done' | 'skipped', optionId: string | null = null) => {
    setChoosing(false);
    onAction?.({ kind: 'mark', body: { date, itemType: 'meal', refId: meal.id, status, optionId } });
  };
  const exchanges = exchangesLabel(meal.exchanges);
  const visibleOptions = chosen ? [chosen] : meal.options;

  return (
    <Card className={cn(meal.entry?.status === 'done' && 'border-primary/40')}>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <CardTitle className="text-base">{meal.name}</CardTitle>
            <p className="text-xs text-muted-foreground">
              {[meal.scheduledTime, MEAL_TYPES[meal.mealType]?.label !== meal.name ? MEAL_TYPES[meal.mealType]?.label : null].filter(Boolean).join(' · ')}
            </p>
          </div>
          {meal.entry && <StatusBadge status={meal.entry.status} />}
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {exchanges && <p className="text-muted-foreground">Intercambios: {exchanges}</p>}
        {visibleOptions.length > 0 && (
          <ul className="space-y-2">
            {visibleOptions.map((o) => (
              <li key={o.id} className="rounded-md bg-muted/60 px-3 py-2">
                {meal.options.length > 1 && <p className="font-medium">{o.label}</p>}
                <p className="text-muted-foreground">{o.items.map(itemLabel).join(', ') || 'Sin alimentos indicados'}</p>
              </li>
            ))}
          </ul>
        )}
        {meal.instructions && <p className="text-muted-foreground">{meal.instructions}</p>}
        {meal.entry?.note && <p className="italic text-muted-foreground">“{meal.entry.note}”</p>}

        {editable && onAction && (
          <div className="flex flex-wrap gap-2">
            {!meal.entry && !choosing && (
              <>
                <Button size="sm" disabled={busy} onClick={() => (meal.options.length > 1 ? setChoosing(true) : mark('done', meal.options[0]?.id ?? null))}>
                  <Check className="size-4" /> Lo comí
                </Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => mark('skipped')}>
                  No lo comí
                </Button>
              </>
            )}
            {choosing && (
              <div className="w-full space-y-2">
                <p className="font-medium">¿Cuál opción comiste?</p>
                <div className="flex flex-wrap gap-2">
                  {meal.options.map((o) => (
                    <Button key={o.id} size="sm" variant="secondary" disabled={busy} onClick={() => mark('done', o.id)}>
                      {o.label}
                    </Button>
                  ))}
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => mark('done')}>
                    Otra cosa parecida
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setChoosing(false)}>
                    Cancelar
                  </Button>
                </div>
              </div>
            )}
            {meal.entry && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => onAction({ kind: 'unmark', body: { date, itemType: 'meal', refId: meal.id } })}>
                Deshacer
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function SupplementRow({
  s,
  date,
  editable,
  busy,
  onAction,
}: {
  s: ChecklistSupplement;
  date: string;
  editable: boolean;
  busy: boolean;
  onAction?: (a: ChecklistAction) => void;
}) {
  const done = s.entry?.status === 'done';
  const detail = [s.dose, s.scheduledTime, s.timingNote].filter(Boolean).join(' · ');
  return (
    <li className="flex items-center gap-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{s.name}</p>
        {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
      </div>
      {editable && onAction ? (
        <Button
          size="sm"
          variant={done ? 'default' : 'outline'}
          disabled={busy}
          aria-pressed={done}
          onClick={() =>
            onAction(
              done
                ? { kind: 'unmark', body: { date, itemType: 'supplement', refId: s.id } }
                : { kind: 'mark', body: { date, itemType: 'supplement', refId: s.id, status: 'done' } },
            )
          }
        >
          {done ? <Check className="size-4" /> : null}
          {done ? 'Tomado' : 'Lo tomé'}
        </Button>
      ) : s.entry ? (
        <StatusBadge status={s.entry.status} />
      ) : (
        <span className="text-xs text-muted-foreground">Sin marcar</span>
      )}
    </li>
  );
}

function WaterCard({ day, editable, busy, onAction }: { day: ChecklistDay; editable: boolean; busy: boolean; onAction?: (a: ChecklistAction) => void }) {
  const { goalMl, totalMl, entries } = day.water;
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Droplet className="size-4 text-primary" /> Agua
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p>
          <span className="text-lg font-semibold tabular-nums">{formatNumber(totalMl / 1000, 2)} L</span>
          {goalMl > 0 && <span className="text-muted-foreground"> de {formatNumber(goalMl / 1000, 1)} L</span>}
        </p>
        {goalMl > 0 && <ProgressBar value={totalMl} max={goalMl} label="Agua del día" />}
        {editable && onAction && (
          <div className="flex flex-wrap gap-2">
            {[WATER_STEP_ML, WATER_STEP_ML * 2].map((ml) => (
              <Button key={ml} size="sm" variant="secondary" disabled={busy} onClick={() => onAction({ kind: 'water', date: day.date, quantityMl: ml })}>
                + {ml} ml
              </Button>
            ))}
          </div>
        )}
        {entries.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {entries.map((w) => (
              <li key={w.id} className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs">
                {w.quantityMl} ml · {timeFmt.format(new Date(w.recordedAt))}
                {editable && onAction && (
                  <button
                    type="button"
                    className="rounded-full p-0.5 text-muted-foreground hover:text-foreground"
                    aria-label={`Quitar ${w.quantityMl} ml`}
                    disabled={busy}
                    onClick={() => onAction({ kind: 'removeWater', date: day.date, id: w.id })}
                  >
                    <X className="size-3" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * El día del cliente: avance, comidas, suplementos y agua. En el portal se
 * marca; el profesional lo ve igual pero sin botones.
 */
export function ChecklistDayView({
  day,
  onAction,
  busy = false,
  error,
  audience,
}: {
  day: ChecklistDay;
  onAction?: (a: ChecklistAction) => void;
  busy?: boolean;
  error?: unknown;
  audience: 'client' | 'professional';
}) {
  const editable = day.editable && !!onAction;
  const you = audience === 'client';
  return (
    <div className="space-y-4">
      {error instanceof ApiError && <Alert>{error.message}</Alert>}
      {!day.plan && (
        <Alert tone="info">
          {day.nextPlanFrom
            ? `${you ? 'Tu plan empieza' : 'El plan empieza'} el ${formatDate(day.nextPlanFrom)}.`
            : `${you ? 'No tenés' : 'No tiene'} un plan alimenticio vigente este día.`}
        </Alert>
      )}
      {(day.plan || day.summary.workoutsPlanned > 0) && <DaySummary day={day} />}
      {you && !day.editable && day.date < day.today && day.plan && <p className="text-sm text-muted-foreground">Este día ya no se puede cambiar.</p>}
      {you && !day.editable && day.date > day.today && <p className="text-sm text-muted-foreground">Podés marcar este día cuando llegue.</p>}

      {day.meals.map((m) => (
        <MealCard key={m.id} meal={m} date={day.date} editable={editable} busy={busy} onAction={onAction} />
      ))}

      {day.supplements.length > 0 && (
        <Card>
          <CardHeader className="pb-0">
            <CardTitle className="text-base">Suplementos</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {day.supplements.map((s) => (
                <SupplementRow key={s.id} s={s} date={day.date} editable={editable} busy={busy} onAction={onAction} />
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {(day.plan || day.water.totalMl > 0 || editable) && <WaterCard day={day} editable={editable} busy={busy} onAction={onAction} />}
      {day.plan?.notes && (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">{day.plan.notes}</CardContent>
        </Card>
      )}
    </div>
  );
}
