import { addDaysIso, type Routine, type RoutineExercise, type RoutineSession, WEEKDAY_BITS, weekdayMondayZero, type WorkoutStatus, type WorkoutWeekLog } from '@sn/shared';
import {
  Activity,
  BedDouble,
  BicepsFlexed,
  Bike,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CircleX,
  Clock,
  Dumbbell,
  Footprints,
  HeartPulse,
  type LucideIcon,
  PersonStanding,
  Repeat,
  Target,
  Timer,
  Trophy,
  Weight,
} from 'lucide-react';
import { mondayOf, useCountUp } from '@/features/checklist/diet-day';
import { cn } from '@/lib/cn';

// -----------------------------------------------------------------------------
// Íconos por grupo muscular (propios, por palabras clave)
// -----------------------------------------------------------------------------

const ICON_RULES: Array<{ test: RegExp; icon: LucideIcon; tone: string }> = [
  { test: /bici|spinning|ciclismo/, icon: Bike, tone: 'bg-info-soft text-info-soft-foreground' },
  { test: /cardio|correr|trote|caminad|carrera|hiit|saltar|cuerda|el[ií]ptica/, icon: HeartPulse, tone: 'bg-attention-soft text-attention-soft-foreground' },
  { test: /movilidad|estira|flexib|yoga|calent/, icon: Activity, tone: 'bg-violet-soft text-violet-soft-foreground' },
  { test: /pierna|cu[aá]dri|gl[uú]te|femoral|isquio|pantorr|gemel|aductor|abductor|sentadilla|zancada|prensa/, icon: Footprints, tone: 'bg-secondary text-secondary-foreground' },
  { test: /pecho|espalda|hombro|dorsal|trapecio|torso|deltoid|press|remo|jal[oó]n/, icon: Dumbbell, tone: 'bg-secondary text-secondary-foreground' },
  { test: /b[ií]ceps|tr[ií]ceps|brazo|antebrazo|curl/, icon: BicepsFlexed, tone: 'bg-accent-soft text-accent-soft-foreground' },
  { test: /core|abdom|zona media|oblicu|plancha|lumbar/, icon: Target, tone: 'bg-warning-soft text-warning-soft-foreground' },
  { test: /cuerpo completo|full|todo el cuerpo/, icon: PersonStanding, tone: 'bg-info-soft text-info-soft-foreground' },
];

export function trainingLook(text: string | null | undefined): { icon: LucideIcon; tone: string } {
  const t = (text ?? '').toLowerCase();
  const rule = ICON_RULES.find((r) => r.test.test(t));
  return rule ?? { icon: Dumbbell, tone: 'bg-secondary text-secondary-foreground' };
}

export function TrainingIcon({ text, className }: { text: string | null | undefined; className?: string }) {
  const { icon: Icon, tone } = trainingLook(text);
  return (
    <span aria-hidden className={cn('grid shrink-0 place-items-center rounded-xl', tone, className ?? 'size-10')}>
      <Icon className="size-[55%]" strokeWidth={2.2} />
    </span>
  );
}

/** Grupo muscular de una sesión: su enfoque o los músculos de sus ejercicios. */
export function sessionGroup(s: RoutineSession): string {
  if (s.focus?.trim()) return s.focus.trim();
  const muscles = [...new Set(s.exercises.map((e) => e.primaryMuscle).filter((m): m is string => !!m))];
  if (muscles.length === 0) return s.name;
  return muscles.length > 3 ? `${muscles.slice(0, 3).join(', ')} y más` : muscles.join(', ');
}

// -----------------------------------------------------------------------------
// Estado de cada día
// -----------------------------------------------------------------------------

/** Lo que la semana necesita de la rutina: nombre, objetivo y sesiones. */
export type WeekRoutine = Pick<Routine, 'name' | 'goal'> & { sessions: RoutineSession[] };

export type DayState = 'completed' | 'partial' | 'skipped' | 'pending' | 'missed' | 'rest';

export interface WeekDayInfo {
  date: string;
  weekday: number;
  sessions: RoutineSession[];
  logs: WorkoutWeekLog[];
  state: DayState;
}

export function planOfDay(routine: WeekRoutine | null, date: string): RoutineSession[] {
  if (!routine) return [];
  const bit = WEEKDAY_BITS[weekdayMondayZero(date)]!;
  return routine.sessions.filter((s) => (s.daysOfWeek & bit) !== 0);
}

function stateOf(planned: RoutineSession[], logs: WorkoutWeekLog[], date: string, today: string): DayState {
  if (logs.length > 0) {
    const byId = new Map(logs.map((l) => [l.sessionId, l.status] as const));
    const statuses: WorkoutStatus[] = [...byId.values()];
    if (statuses.every((s) => s === 'skipped')) return 'skipped';
    const plannedDone = planned.every((s) => byId.get(s.id) === 'completed');
    if (planned.length === 0 ? statuses.includes('completed') : plannedDone) return 'completed';
    return 'partial';
  }
  if (planned.length === 0) return 'rest';
  return date >= today ? 'pending' : 'missed';
}

export function buildWeek(routine: WeekRoutine | null, monday: string, today: string, logs: readonly WorkoutWeekLog[]): WeekDayInfo[] {
  // Lo registrado en una versión anterior de la rutina se reconoce por el nombre de la sesión.
  const sessions = routine?.sessions ?? [];
  const ids = new Set(sessions.map((s) => s.id));
  const byName = new Map(sessions.map((s) => [s.name.trim().toLowerCase(), s.id]));
  const mapped = logs.flatMap((l) => {
    const id = ids.has(l.sessionId) ? l.sessionId : byName.get(l.sessionName.trim().toLowerCase());
    return id ? [{ ...l, sessionId: id }] : [];
  });
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDaysIso(monday, i);
    const sessions = planOfDay(routine, date);
    const dayLogs = mapped.filter((l) => l.date === date);
    return { date, weekday: i, sessions, logs: dayLogs, state: stateOf(sessions, dayLogs, date, today) };
  });
}

export const STATE_LOOK: Record<DayState, { label: string; icon: LucideIcon; chip: string; dot: string }> = {
  completed: { label: 'Completado', icon: CircleCheck, chip: 'bg-primary text-primary-foreground', dot: 'bg-primary text-primary-foreground' },
  partial: { label: 'Incompleto', icon: CircleDashed, chip: 'bg-warning-soft text-warning-soft-foreground', dot: 'bg-warning-soft text-warning-soft-foreground' },
  skipped: { label: 'No lo hice', icon: CircleX, chip: 'bg-muted text-muted-foreground', dot: 'bg-muted text-muted-foreground' },
  pending: { label: 'Pendiente', icon: Clock, chip: 'bg-secondary text-secondary-foreground', dot: 'bg-card text-primary ring-2 ring-primary/40' },
  missed: { label: 'Sin registrar', icon: CircleDashed, chip: 'bg-attention-soft text-attention-soft-foreground', dot: 'bg-attention-soft text-attention-soft-foreground' },
  rest: { label: 'Descanso', icon: BedDouble, chip: 'bg-muted text-muted-foreground', dot: 'bg-muted text-muted-foreground' },
};

export function StateChip({ state, className }: { state: DayState; className?: string }) {
  const look = STATE_LOOK[state];
  const Icon = look.icon;
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold', look.chip, className)}>
      <Icon aria-hidden className="size-3.5" strokeWidth={2.5} />
      {look.label}
    </span>
  );
}

const SHORT_DAYS = ['L', 'K', 'M', 'J', 'V', 'S', 'D'];
const LONG_DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export const dayName = (i: number) => LONG_DAYS[i]!;
const dayNum = (date: string) => Number(date.slice(8, 10));
const monthShort = (date: string) => new Intl.DateTimeFormat('es-CR', { month: 'short' }).format(new Date(`${date}T12:00:00`)).replace('.', '');

/** Días a la semana que cubre la rutina (uniendo las sesiones con día fijo). */
export function daysPerWeek(routine: WeekRoutine): number {
  const mask = routine.sessions.reduce((m, s) => m | s.daysOfWeek, 0);
  return WEEKDAY_BITS.filter((b) => (mask & b) !== 0).length;
}

// -----------------------------------------------------------------------------
// Encabezado: rutina, frecuencia, objetivo y avance de la semana
// -----------------------------------------------------------------------------

function ProgressRing({ done, total }: { done: number; total: number }) {
  const pct = total > 0 ? done / total : 0;
  const shown = useCountUp(pct * 100);
  const r = 38;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative grid size-28 shrink-0 place-items-center">
      <svg viewBox="0 0 96 96" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="48" cy="48" r={r} fill="none" strokeWidth="9" className="stroke-primary-foreground/20" />
        <circle
          cx="48"
          cy="48"
          r={r}
          fill="none"
          strokeWidth="9"
          strokeLinecap="round"
          className="progress-motion stroke-primary-foreground transition-[stroke-dashoffset] duration-700 ease-out"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.min(1, pct))}
        />
      </svg>
      <div className="text-center leading-none">
        <p className="text-2xl font-extrabold tabular-nums">{Math.round(shown)}%</p>
        <p className="mt-1 text-[10px] font-medium uppercase tracking-wide text-primary-foreground/80">semana</p>
      </div>
    </div>
  );
}

export function TrainingHero({ routine, week }: { routine: WeekRoutine; week: WeekDayInfo[] }) {
  const planned = week.filter((d) => d.sessions.length > 0);
  const done = planned.filter((d) => d.state === 'completed').length;
  const perWeek = daysPerWeek(routine);
  const free = routine.sessions.filter((s) => s.daysOfWeek === 0).length;
  const exercises = routine.sessions.reduce((n, s) => n + s.exercises.length, 0);
  return (
    <section
      aria-label="Tu rutina"
      className="relative animate-enter overflow-hidden rounded-3xl bg-gradient-to-br from-primary to-primary-hover p-5 text-primary-foreground shadow-[0_14px_40px_-16px_rgb(21_128_61/0.6)]"
    >
      <div aria-hidden className="pointer-events-none absolute -right-14 -top-16 size-52 rounded-full bg-accent/40 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-20 left-10 size-44 rounded-full bg-primary-foreground/10 blur-2xl" />
      <Dumbbell aria-hidden className="pointer-events-none absolute -bottom-6 right-4 size-28 rotate-[-20deg] text-primary-foreground/10" />
      <div className="relative flex items-center gap-4">
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary-foreground/80">Mi rutina semanal</p>
          <h2 className="text-xl font-extrabold leading-tight tracking-tight">{routine.name}</h2>
          {routine.goal && (
            <p className="flex items-start gap-1.5 text-sm text-primary-foreground/90">
              <Trophy aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{routine.goal}</span>
            </p>
          )}
        </div>
        <ProgressRing done={done} total={planned.length} />
      </div>
      <div className="relative mt-4 grid grid-cols-3 gap-2">
        <HeroStat icon={CalendarDays} value={perWeek > 0 ? `${perWeek}` : '—'} label={perWeek === 1 ? 'día por semana' : 'días por semana'} />
        <HeroStat icon={CircleCheck} value={`${done}/${planned.length}`} label="hechos esta semana" />
        <HeroStat icon={Repeat} value={`${routine.sessions.length}`} label={free > 0 ? `sesiones · ${free} libre${free === 1 ? '' : 's'}` : `sesiones · ${exercises} ejerc.`} />
      </div>
    </section>
  );
}

function HeroStat({ icon: Icon, value, label }: { icon: LucideIcon; value: string; label: string }) {
  return (
    <div className="rounded-2xl bg-primary-foreground/15 px-3 py-2.5 ring-1 ring-primary-foreground/15 backdrop-blur-sm">
      <Icon aria-hidden className="size-4 text-primary-foreground/80" />
      <p className="mt-1 text-lg font-extrabold leading-none tabular-nums">{value}</p>
      <p className="mt-0.5 text-[11px] leading-tight text-primary-foreground/80">{label}</p>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Semana: tira de días y tarjetas por día
// -----------------------------------------------------------------------------

export function TrainingWeekStrip({
  week,
  selected,
  today,
  onSelect,
}: {
  week: WeekDayInfo[];
  selected: string;
  today: string;
  onSelect: (d: string) => void;
}) {
  const monday = week[0]!.date;
  const sunday = week[6]!.date;
  const range = `${dayNum(monday)} ${monthShort(monday)} al ${dayNum(sunday)} ${monthShort(sunday)}`;
  const thisWeek = mondayOf(today) === monday;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onSelect(addDaysIso(selected, -7))}
          className="grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Semana anterior"
        >
          <ChevronLeft className="size-5" />
        </button>
        <div className="text-center">
          <p className="text-sm font-semibold">{thisWeek ? 'Esta semana' : `Semana del ${range}`}</p>
          {thisWeek ? (
            <p className="text-xs text-muted-foreground">{range}</p>
          ) : (
            <button type="button" onClick={() => onSelect(today)} className="text-xs font-semibold text-primary hover:underline">
              Volver a hoy
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => onSelect(addDaysIso(selected, 7))}
          className="grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Semana siguiente"
        >
          <ChevronRight className="size-5" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {week.map((d) => {
          const look = STATE_LOOK[d.state];
          const Icon = look.icon;
          const active = d.date === selected;
          return (
            <button
              key={d.date}
              type="button"
              onClick={() => onSelect(d.date)}
              aria-pressed={active}
              aria-label={`${dayName(d.weekday)} ${dayNum(d.date)}: ${look.label}`}
              className={cn(
                'flex flex-col items-center gap-1 rounded-2xl py-2 text-xs transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active ? 'bg-card shadow-md ring-2 ring-primary' : 'hover:bg-card/70',
              )}
            >
              <span className={cn('font-semibold', d.date === today ? 'text-primary' : 'text-muted-foreground')}>{SHORT_DAYS[d.weekday]}</span>
              <span className={cn('text-base font-bold tabular-nums', d.date === today && 'text-primary')}>{dayNum(d.date)}</span>
              <span className={cn('grid size-6 place-items-center rounded-full', look.dot)}>
                <Icon aria-hidden className="size-3.5" strokeWidth={2.5} />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Detalle de un ejercicio en columnas: series × reps, carga y descanso (solo lo que tiene valor). */
export function ExerciseStats({ e }: { e: RoutineExercise }) {
  const volume = e.sets && e.reps ? `${e.sets} × ${e.reps}` : e.sets ? `${e.sets} series` : e.reps ? `${e.reps} reps` : (e.duration ?? e.distance);
  const extra = [
    e.duration && volume !== e.duration ? e.duration : null,
    e.distance && volume !== e.distance ? e.distance : null,
    e.effort ? (/^\d+([.,]\d+)?$/.test(e.effort.trim()) ? `RPE ${e.effort.trim()}` : e.effort) : null,
    e.tempo ? `tempo ${e.tempo}` : null,
  ].filter(Boolean);
  const stats: Array<{ icon: LucideIcon; label: string; value: string }> = [];
  if (volume) stats.push({ icon: Repeat, label: 'Series', value: volume });
  if (e.load) stats.push({ icon: Weight, label: 'Carga', value: e.load });
  if (e.restSeconds != null) stats.push({ icon: Timer, label: 'Descanso', value: e.restSeconds >= 60 && e.restSeconds % 60 === 0 ? `${e.restSeconds / 60} min` : `${e.restSeconds} s` });
  return (
    <>
      {stats.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {stats.map((s) => (
            <span key={s.label} className="inline-flex items-center gap-1 rounded-lg bg-muted px-2 py-0.5 text-xs font-semibold tabular-nums" title={s.label}>
              <s.icon aria-hidden className="size-3.5 text-primary" />
              <span className="sr-only">{s.label}: </span>
              {s.value}
            </span>
          ))}
        </div>
      )}
      {extra.length > 0 && <p className="mt-1 text-xs text-muted-foreground">{extra.join(' · ')}</p>}
    </>
  );
}

/** Tarjeta de un día de la semana: grupo muscular, ejercicios y estado. */
export function WeekDayCard({ day, today, selected, onSelect }: { day: WeekDayInfo; today: string; selected: boolean; onSelect: () => void }) {
  const isToday = day.date === today;
  const group = day.sessions.map(sessionGroup).join(' · ');
  const exercises = day.sessions.flatMap((s) => s.exercises);
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        'group w-full min-w-0 rounded-2xl border bg-card p-3 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        selected && 'border-primary ring-2 ring-primary/30',
        day.state === 'rest' && !selected && 'bg-muted/40 shadow-none',
      )}
    >
      <div className="flex items-center gap-3">
        <div className={cn('grid w-11 shrink-0 place-items-center rounded-xl py-1.5 text-center', isToday ? 'bg-primary text-primary-foreground' : 'bg-muted')}>
          <span className="text-[10px] font-bold uppercase leading-none">{dayName(day.weekday).slice(0, 3)}</span>
          <span className="text-lg font-extrabold leading-tight tabular-nums">{dayNum(day.date)}</span>
        </div>
        <div className="min-w-0 flex-1">
          {day.sessions.length > 0 ? (
            <>
              <p className="truncate font-semibold">{day.sessions.map((s) => s.name).join(' + ')}</p>
              <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                <TrainingIcon text={`${group} ${day.sessions[0]!.name}`} className="size-5 rounded-md" />
                <span className="truncate">{group}</span>
                {day.sessions[0]!.scheduledTime && <span className="shrink-0">· {day.sessions[0]!.scheduledTime}</span>}
              </p>
            </>
          ) : (
            <>
              <p className="flex items-center gap-1.5 font-semibold text-muted-foreground">
                <BedDouble aria-hidden className="size-4" />
                Descanso
              </p>
              <p className="text-xs text-muted-foreground">{day.logs.length > 0 ? 'Registraste una sesión libre' : 'Recuperá energía'}</p>
            </>
          )}
        </div>
        {day.state !== 'rest' && <StateChip state={day.state} className="shrink-0" />}
      </div>
      {exercises.length > 0 && (
        <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
          {exercises.slice(0, 6).map((e) => (
            <li key={e.id} className="flex items-center gap-2 rounded-xl bg-muted/50 px-2 py-1.5 text-xs">
              <TrainingIcon text={`${e.primaryMuscle ?? ''} ${e.exerciseName}`} className="size-7 rounded-lg" />
              <span className="min-w-0 flex-1 truncate font-medium">{e.exerciseName}</span>
              {e.sets && e.reps ? <span className="shrink-0 font-semibold tabular-nums text-muted-foreground">{`${e.sets}×${e.reps}`}</span> : null}
            </li>
          ))}
          {exercises.length > 6 && <li className="px-2 py-1 text-xs font-medium text-muted-foreground">y {exercises.length - 6} más</li>}
        </ul>
      )}
    </button>
  );
}
