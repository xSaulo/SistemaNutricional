import { dayNutrition } from '@sn/shared';
import {
  Bell,
  BookOpen,
  CalendarDays,
  Camera,
  ChartLine,
  ChevronRight,
  CircleUser,
  ClipboardCheck,
  Dumbbell,
  Droplet,
  Flame,
  LogOut,
  type LucideIcon,
  MessageCircle,
  Salad,
  ShieldCheck,
  Utensils,
} from 'lucide-react';
import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router';
import { useCurrentSession } from '@/features/auth/require-session';
import { useLogout } from '@/features/auth/session';
import { usePortalAppointments } from '@/features/appointments/queries';
import { usePortalDay } from '@/features/checklist/queries';
import { useCountUp } from '@/features/checklist/diet-day';
import { useUnreadMessages } from '@/features/messaging/queries';
import { usePortalQuestionnaire } from '@/features/questionnaires/queries';
import { usePortalTraining } from '@/features/training/queries';
import { ProfileSwitcher } from '@/layouts/profile-switcher';
import { cn } from '@/lib/cn';
import { formatNumber, formatWhenNear } from '@/lib/format';

type Shortcut = { to: string; label: string; hint: string; icon: LucideIcon; tone: string; badge?: number | string | null };

const dateFmt = new Intl.DateTimeFormat('es-CR', { weekday: 'long', day: 'numeric', month: 'long' });

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
}

/** Anillo chico del resumen: blanco sobre el verde. */
function MiniRing({ value }: { value: number }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, value));
  return (
    <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden>
      <circle cx="50" cy="50" r={r} fill="none" strokeWidth="6" className="stroke-current opacity-20" />
      <circle
        cx="50"
        cy="50"
        r={r}
        fill="none"
        strokeWidth="6"
        strokeLinecap="round"
        className="progress-motion stroke-accent"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - pct)}
        style={{ transition: 'stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1)' }}
      />
    </svg>
  );
}

/** Resumen corto de hoy: calorías, comidas, agua y entrenamiento, con acceso a la dieta. */
function TodayCard() {
  const day = usePortalDay('');
  const training = usePortalTraining('');
  const nut = useMemo(() => (day.data ? dayNutrition(day.data) : null), [day.data]);
  const kcal = useCountUp(nut?.eaten.energyKcal ?? 0);
  const kcalText = formatNumber(kcal, 0);
  const d = day.data;
  const s = d?.summary;
  const planned = training.data?.sessions.filter((x) => x.planned) ?? [];
  const workout = planned[0];
  const ringValue = nut?.available && nut.goal.energyKcal ? nut.eaten.energyKcal / nut.goal.energyKcal : s?.mealsPlanned ? s.mealsDone / s.mealsPlanned : 0;

  return (
    <Link
      to="/portal/dieta"
      className="group relative block overflow-hidden rounded-3xl bg-gradient-to-br from-primary to-primary-hover p-5 text-primary-foreground shadow-[0_16px_40px_-18px_rgb(21_128_61/0.7)] transition-transform duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <div aria-hidden className="pointer-events-none absolute -right-12 -top-12 size-48 rounded-full bg-accent/30 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-16 left-10 size-40 rounded-full bg-accent/15 blur-3xl" />
      <div className="relative flex items-center gap-3 sm:gap-4">
        <div className="relative size-28 shrink-0">
          <MiniRing value={ringValue} />
          {/* El texto va en el hueco del anillo, con aire para que nunca lo toque. */}
          <div className="absolute inset-3.5 flex flex-col items-center justify-center gap-0.5 text-center leading-none">
            {nut?.available ? (
              <>
                <Flame aria-hidden className="size-3.5 text-accent" />
                <span className={cn('font-extrabold tabular-nums', kcalText.length > 5 ? 'text-base' : 'text-lg')}>{kcalText}</span>
                <span className="text-[10px] font-medium text-primary-foreground/75">de {formatNumber(nut.goal.energyKcal ?? 0, 0)}</span>
                <span className="text-[10px] font-medium text-primary-foreground/75">kcal</span>
              </>
            ) : (
              <>
                <Utensils aria-hidden className="size-3.5 text-accent" />
                <span className="text-lg font-extrabold tabular-nums">{s ? `${s.mealsDone}/${s.mealsPlanned}` : '—'}</span>
                <span className="text-[10px] font-medium text-primary-foreground/75">comidas</span>
              </>
            )}
          </div>
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary-foreground/70">Tu día de hoy</p>
          {!d ? (
            <p className="text-sm text-primary-foreground/80">Cargando…</p>
          ) : !d.plan && !workout ? (
            <p className="text-sm font-medium">Todavía no tenés un plan para hoy.</p>
          ) : (
            <ul className="space-y-1 text-sm font-semibold">
              {s && s.mealsPlanned > 0 && (
                <li className="flex items-center gap-2">
                  <Salad aria-hidden className="size-4 text-accent" />
                  {s.mealsDone} de {s.mealsPlanned} comidas
                </li>
              )}
              {d.water.goalMl > 0 && (
                <li className="flex items-center gap-2">
                  <Droplet aria-hidden className="size-4 text-accent" />
                  <span className="whitespace-nowrap">
                    {formatNumber(d.water.totalMl / 1000, 2)} de {formatNumber(d.water.goalMl / 1000, 1)} L<span className="sr-only"> de agua</span>
                  </span>
                </li>
              )}
              {workout && (
                <li className="flex items-start gap-2">
                  <Dumbbell aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" />
                  <span className="line-clamp-2 leading-snug">
                    {workout.session.name}
                    <span className="font-medium text-primary-foreground/75">{workout.log ? ' · hecho' : ' · pendiente'}</span>
                  </span>
                </li>
              )}
            </ul>
          )}
        </div>
        <ChevronRight aria-hidden className="size-5 shrink-0 text-primary-foreground/70 transition-transform group-hover:translate-x-0.5" />
      </div>
    </Link>
  );
}

function ShortcutTile({ s }: { s: Shortcut }) {
  return (
    <Link
      to={s.to}
      className="group relative flex min-h-28 flex-col justify-between gap-3 rounded-3xl border bg-card p-4 shadow-[0_1px_3px_rgb(16_24_40/0.06)] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-[0_10px_24px_-14px_rgb(21_128_61/0.45)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className={cn('grid size-11 place-items-center rounded-2xl transition-transform duration-200 group-hover:scale-105', s.tone)}>
        <s.icon aria-hidden className="size-5" strokeWidth={2} />
      </span>
      <span className="min-w-0">
        <span className="block font-bold leading-tight">{s.label}</span>
        <span className="block truncate text-xs text-muted-foreground">{s.hint}</span>
      </span>
      {s.badge != null && s.badge !== 0 && (
        <span className="absolute right-3 top-3 min-w-6 rounded-full bg-attention px-1.5 text-center text-xs font-bold leading-6 text-attention-foreground">{s.badge}</span>
      )}
    </Link>
  );
}

/** Inicio del portal del cliente (D163): resumen de hoy y accesos directos a todo lo suyo. */
export function PortalHomePage() {
  const session = useCurrentSession();
  const unread = useUnreadMessages(true);
  const questionnaire = usePortalQuestionnaire();
  const appointments = usePortalAppointments();
  const logout = useLogout();
  const navigate = useNavigate();
  const next = appointments.data?.pages[0]?.upcoming[0];
  const pendingQ = questionnaire.data?.current?.status === 'pending' ? questionnaire.data.current : null;

  const main: Shortcut[] = [
    { to: '/portal/dieta', label: 'Dieta', hint: 'Tu plan y lo que comiste', icon: Salad, tone: 'bg-accent-soft text-accent-soft-foreground' },
    { to: '/portal/entrenamiento', label: 'Entrenamiento', hint: 'Tu rutina de hoy', icon: Dumbbell, tone: 'bg-info-soft text-info-soft-foreground' },
    { to: '/portal/avance', label: 'Mi avance', hint: 'Mediciones y cumplimiento', icon: ChartLine, tone: 'bg-violet-soft text-violet-soft-foreground' },
    { to: '/portal/mensajes', label: 'Mensajes', hint: 'Escribile a tu equipo', icon: MessageCircle, tone: 'bg-secondary text-secondary-foreground', badge: unread.data },
    { to: '/portal/citas', label: 'Citas', hint: 'Tus citas y pedir una', icon: CalendarDays, tone: 'bg-warning-soft text-warning-soft-foreground' },
    {
      to: '/portal/cuestionario',
      label: 'Cuestionario',
      hint: pendingQ ? 'Te toca contestarlo' : 'Cómo te fue en la semana',
      icon: ClipboardCheck,
      tone: 'bg-info-soft text-info-soft-foreground',
      badge: pendingQ ? 1 : null,
    },
    { to: '/portal/fotos', label: 'Mis fotos', hint: 'Fotos de progreso', icon: Camera, tone: 'bg-attention-soft text-attention-soft-foreground' },
    { to: '/portal/guias', label: 'Guías', hint: 'Porciones, medidas y agua', icon: BookOpen, tone: 'bg-accent-soft text-accent-soft-foreground' },
  ];
  const more: Shortcut[] = [
    { to: '/portal/avisos', label: 'Avisos', hint: 'Recordatorios y avisos', icon: Bell, tone: 'bg-muted text-muted-foreground' },
    { to: '/portal/datos', label: 'Mis datos', hint: 'Descargar o pedir cambios', icon: ShieldCheck, tone: 'bg-muted text-muted-foreground' },
    { to: '/portal/cuenta', label: 'Mi cuenta', hint: 'Contraseña y seguridad', icon: CircleUser, tone: 'bg-muted text-muted-foreground' },
  ];

  return (
    <div className="stagger space-y-5">
      <div>
        <p className="text-sm font-medium text-muted-foreground first-letter:uppercase">{dateFmt.format(new Date())}</p>
        <h1 className="text-2xl font-bold tracking-tight">
          {greeting()}, {session.user.firstName}
        </h1>
      </div>

      <TodayCard />

      {(pendingQ || next) && (
        <div className="space-y-2">
          {pendingQ && (
            <Link
              to="/portal/cuestionario"
              className="flex items-center gap-3 rounded-2xl border border-warning-soft-foreground/20 bg-warning-soft px-4 py-3 text-warning-soft-foreground transition-colors hover:border-warning-soft-foreground/40"
            >
              <ClipboardCheck aria-hidden className="size-5 shrink-0" />
              <span className="min-w-0 flex-1 text-sm">
                <span className="block font-semibold">Cuestionario de la semana</span>
                <span className="block text-xs">Tenés hasta {formatWhenNear(pendingQ.dueAt).replace(/^./, (c) => c.toLowerCase())}.</span>
              </span>
              <ChevronRight aria-hidden className="size-5 shrink-0" />
            </Link>
          )}
          {next && (
            <Link to="/portal/citas" className="flex items-center gap-3 rounded-2xl border bg-card px-4 py-3 shadow-sm transition-colors hover:border-primary/30">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-ink text-ink-foreground">
                <CalendarDays aria-hidden className="size-5" />
              </span>
              <span className="min-w-0 flex-1 text-sm">
                <span className="block font-semibold">{next.status === 'confirmed' ? 'Tu próxima cita' : 'Cita por confirmar'}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {formatWhenNear(next.startsAt)} · {next.professionalName}
                </span>
              </span>
              <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            </Link>
          )}
        </div>
      )}

      <section aria-labelledby="accesos" className="space-y-3">
        <h2 id="accesos" className="text-base font-bold">
          Todo lo tuyo
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {main.map((s) => (
            <ShortcutTile key={s.to} s={s} />
          ))}
        </div>
      </section>

      <section aria-label="Tu cuenta" className="overflow-hidden rounded-3xl border bg-card">
        <ul className="divide-y">
          {more.map((l) => (
            <li key={l.to}>
              <Link to={l.to} className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl', l.tone)}>
                  <l.icon aria-hidden className="size-5" strokeWidth={1.9} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{l.label}</span>
                  <span className="block text-sm text-muted-foreground">{l.hint}</span>
                </span>
                <ChevronRight aria-hidden className="size-5 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <ProfileSwitcher />
        <button
          type="button"
          disabled={logout.isPending}
          onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/ingresar', { replace: true }) })}
          className="flex min-h-11 items-center gap-2 rounded-md px-3 text-sm font-semibold text-destructive hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
        >
          <LogOut aria-hidden className="size-5" />
          Salir
        </button>
      </div>
    </div>
  );
}
