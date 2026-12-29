import { type Routine, type RoutineExercise, type RoutineSession, WEEKDAY_BITS, type WorkoutWeekLog } from '@sn/shared';
import {
  Activity,
  BicepsFlexed,
  Bike,
  CircleCheck,
  Dumbbell,
  Flame,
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
import { useCountUp } from '@/features/checklist/diet-day';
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

/** Lo que la vista necesita de la rutina: nombre, objetivo y sesiones. */
export type WeekRoutine = Pick<Routine, 'name' | 'goal'> & { sessions: RoutineSession[] };

/** Meta de la semana: los días que sugiere la rutina o, si no tiene días, una vez cada sesión. */
export function weeklyTarget(routine: WeekRoutine): number {
  const mask = routine.sessions.reduce((m, s) => m | s.daysOfWeek, 0);
  const days = WEEKDAY_BITS.filter((b) => (mask & b) !== 0).length;
  return days > 0 ? days : routine.sessions.length;
}

/** Sesiones completadas en la semana (cada sesión cuenta una vez por día). */
export function completedThisWeek(logs: readonly WorkoutWeekLog[], monday: string): number {
  return new Set(logs.filter((l) => l.date >= monday && l.status === 'completed').map((l) => `${l.date}|${l.sessionName}`)).size;
}

// -----------------------------------------------------------------------------
// Encabezado: rutina, objetivo y sesiones hechas en la semana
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

export function TrainingHero({ routine, doneWeek, doneToday }: { routine: WeekRoutine; doneWeek: number; doneToday: number }) {
  const target = weeklyTarget(routine);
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
          <p className="text-xs font-semibold uppercase tracking-wider text-primary-foreground/80">Mi rutina</p>
          <h2 className="text-xl font-extrabold leading-tight tracking-tight">{routine.name}</h2>
          {routine.goal && (
            <p className="flex items-start gap-1.5 text-sm text-primary-foreground/90">
              <Trophy aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{routine.goal}</span>
            </p>
          )}
        </div>
        <ProgressRing done={doneWeek} total={target} />
      </div>
      <div className="relative mt-4 grid grid-cols-3 gap-2">
        <HeroStat icon={CircleCheck} value={`${doneWeek}/${target}`} label="sesiones esta semana" />
        <HeroStat icon={Flame} value={`${doneToday}`} label={doneToday === 1 ? 'sesión hoy' : 'sesiones hoy'} />
        <HeroStat icon={Repeat} value={`${routine.sessions.length}`} label={`sesiones · ${exercises} ejerc.`} />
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

