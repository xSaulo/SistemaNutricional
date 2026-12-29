import { addDaysIso, buildDayEvents, type ClientDayActivity, type DayEvent, type DayEventKind, dayTotals, type DayTotals, PHOTO_POSES } from '@sn/shared';
import {
  Activity,
  Apple,
  Camera,
  ChevronDown,
  CircleCheck,
  CircleSlash,
  ClipboardCheck,
  Clock,
  Droplet,
  Dumbbell,
  type LucideIcon,
  MessageCircle,
  Pill,
  Sparkles,
  Utensils,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Loading } from '@/components/loading';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { AdherenceTrend } from '@/features/checklist/adherence-section';
import { ChecklistDayView, DayNav, dayLabel, ProgressRing } from '@/features/checklist/checklist-day';
import { photoUrl } from '@/features/photos/queries';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { useClientDayActivity } from './queries';

const timeFmt = new Intl.DateTimeFormat('es-CR', { hour: 'numeric', minute: '2-digit' });

const KIND_LOOK: Record<DayEventKind, { icon: LucideIcon; tone: string; label: string }> = {
  meal: { icon: Utensils, tone: 'bg-accent-soft text-accent-soft-foreground', label: 'Comida' },
  supplement: { icon: Pill, tone: 'bg-violet-soft text-violet-soft-foreground', label: 'Suplemento' },
  water: { icon: Droplet, tone: 'bg-info-soft text-info-soft-foreground', label: 'Agua' },
  workout: { icon: Dumbbell, tone: 'bg-attention-soft text-attention-soft-foreground', label: 'Entrenamiento' },
  photo: { icon: Camera, tone: 'bg-warning-soft text-warning-soft-foreground', label: 'Foto' },
  questionnaire: { icon: ClipboardCheck, tone: 'bg-secondary text-secondary-foreground', label: 'Cuestionario' },
  message: { icon: MessageCircle, tone: 'bg-info-soft text-info-soft-foreground', label: 'Mensaje' },
};

/**
 * Seguimiento del día (D160): lo que el cliente hizo en un día, junto. Arriba
 * los números del día, después sus movimientos por hora, las fotos que envió,
 * el detalle de comidas y agua, y la tendencia de los últimos días.
 */
export function DayActivitySection({ clientId, firstName }: { clientId: string; firstName: string }) {
  const [date, setDate] = useState('');
  const q = useClientDayActivity(clientId, date);
  const a = q.data;

  if (q.isPending) return <Loading lines={5} />;
  if (q.error || !a) return <Alert>No pudimos cargar el seguimiento del día.</Alert>;

  const totals = dayTotals(a);
  const events = buildDayEvents(a);
  const isToday = a.date === a.today;

  return (
    <div className={cn('space-y-4 transition-opacity', q.isPlaceholderData && 'opacity-60')} aria-busy={q.isPlaceholderData}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="flex-1">
          <DayNav date={a.date} today={a.today} onChange={setDate} maxDate={a.today} />
        </div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="shrink-0">Ir al día</span>
          <Input type="date" value={a.date} max={a.today} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-auto" />
        </label>
      </div>

      <DayHero activity={a} totals={totals} firstName={firstName} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
        <Timeline events={events} extraMessages={Math.max(0, (a.messages?.fromClient ?? 0) - (a.messages?.recent.length ?? 0))} isToday={isToday} firstName={firstName} />
        <div className="space-y-4">
          {totals.pending.length > 0 && <Pending items={totals.pending} isToday={isToday} />}
          {a.photos && <PhotosCard clientId={clientId} photos={a.photos} />}
          {a.messages && (a.messages.fromClient > 0 || a.messages.fromTeam > 0) && <MessagesCard messages={a.messages} />}
        </div>
      </div>

      {a.checklist && (a.checklist.plan || a.checklist.meals.length > 0 || a.checklist.supplements.length > 0 || a.checklist.water.totalMl > 0) && (
        <ChecklistDetail activity={a} />
      )}

      {a.checklist && <AdherenceTrend clientId={clientId} today={a.today} selected={a.date} onSelect={setDate} />}
    </div>
  );
}

function DayHero({ activity: a, totals: t, firstName }: { activity: ClientDayActivity; totals: DayTotals; firstName: string }) {
  const when = a.date === a.today ? 'hoy' : a.date === addDaysIso(a.today, -1) ? 'ayer' : `el ${dayLabel(a.date, a.today)}`;
  const tiles: Array<{ key: string; icon: LucideIcon; tone: string; value: string; label: string; to?: string; full?: boolean }> = [];
  if (t.meals) tiles.push({ key: 'meals', icon: Apple, tone: KIND_LOOK.meal.tone, value: `${t.meals.done}/${t.meals.planned}`, label: 'comidas cumplidas', full: t.meals.done >= t.meals.planned });
  if (t.supplements)
    tiles.push({
      key: 'supplements',
      icon: Pill,
      tone: KIND_LOOK.supplement.tone,
      value: `${t.supplements.done}/${t.supplements.planned}`,
      label: 'suplementos tomados',
      full: t.supplements.done >= t.supplements.planned,
    });
  if (t.water)
    tiles.push({
      key: 'water',
      icon: Droplet,
      tone: KIND_LOOK.water.tone,
      value: `${formatNumber(t.water.ml / 1000, 1)} L`,
      label: t.water.goalMl > 0 ? `de ${formatNumber(t.water.goalMl / 1000, 1)} L de agua` : 'de agua',
      full: t.water.goalMl > 0 && t.water.ml >= t.water.goalMl,
    });
  if (t.workouts)
    tiles.push({
      key: 'workouts',
      icon: Dumbbell,
      tone: KIND_LOOK.workout.tone,
      value: t.workouts.planned > 0 ? `${t.workouts.done}/${t.workouts.planned}` : String(t.workouts.done),
      label: t.workouts.done === 1 && t.workouts.planned <= 1 ? 'entrenamiento' : 'entrenamientos',
      full: t.workouts.planned > 0 && t.workouts.done >= t.workouts.planned,
    });
  if (t.photos !== null) tiles.push({ key: 'photos', icon: Camera, tone: KIND_LOOK.photo.tone, value: String(t.photos), label: t.photos === 1 ? 'foto enviada' : 'fotos enviadas', to: '?seccion=fotos' });
  if (t.messages !== null)
    tiles.push({ key: 'messages', icon: MessageCircle, tone: KIND_LOOK.message.tone, value: String(t.messages), label: t.messages === 1 ? 'mensaje suyo' : 'mensajes suyos', to: '?seccion=mensajes' });
  if (t.questionnaires) tiles.push({ key: 'questionnaires', icon: ClipboardCheck, tone: KIND_LOOK.questionnaire.tone, value: String(t.questionnaires), label: 'cuestionario contestado', to: '?seccion=cuestionario' });

  return (
    <section aria-label="Resumen del día" className="animate-enter overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="flex flex-col gap-5 bg-gradient-to-br from-secondary via-card to-card p-5 sm:flex-row sm:items-center sm:p-6">
        {t.scorePct !== null ? (
          <ProgressRing value={t.scorePct} size={88} className="text-primary" />
        ) : (
          <span className="grid size-[88px] shrink-0 place-items-center rounded-full bg-secondary text-primary">
            <Activity aria-hidden className="size-9" />
          </span>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">Seguimiento del día</p>
          <h2 className="text-xl font-bold leading-tight sm:text-2xl">
            {t.events === 0 ? `${firstName} no ha registrado nada ${when}` : `Lo que hizo ${firstName} ${when}`}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t.events === 0
              ? a.date === a.today
                ? 'Lo que marque en su portal aparece aquí en el momento.'
                : 'Ese día no marcó comidas, agua ni entrenamiento, ni envió fotos.'
              : `${t.events} ${t.events === 1 ? 'movimiento' : 'movimientos'}${t.scorePct !== null ? ` · ${formatNumber(t.scorePct, 0)} % de cumplimiento` : ''}`}
          </p>
        </div>
      </div>
      {tiles.length > 0 && (
        <ul className="stagger grid grid-cols-2 gap-px border-t bg-border sm:grid-cols-3 lg:grid-cols-6" aria-label="Números del día">
          {tiles.map((tile) => {
            const Icon = tile.icon;
            const body = (
              <>
                <span className={cn('relative grid size-10 shrink-0 place-items-center rounded-xl', tile.tone)}>
                  <Icon aria-hidden className="size-5" />
                  {tile.full && <CircleCheck aria-label="Completo" className="absolute -bottom-1 -right-1 size-4 rounded-full bg-card text-primary" />}
                </span>
                <span className="min-w-0">
                  <span className="block font-display text-xl font-bold tabular-nums leading-tight">{tile.value}</span>
                  <span className="block text-xs text-muted-foreground">{tile.label}</span>
                </span>
              </>
            );
            return (
              <li key={tile.key} className="bg-card">
                {tile.to ? (
                  <Link to={tile.to} className="flex h-full items-center gap-3 p-4 transition-colors hover:bg-muted/50">
                    {body}
                  </Link>
                ) : (
                  <div className="flex h-full items-center gap-3 p-4">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Timeline({ events, extraMessages, isToday, firstName }: { events: DayEvent[]; extraMessages: number; isToday: boolean; firstName: string }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Clock aria-hidden className="size-4 text-primary" />
          Movimientos del día
        </CardTitle>
        <CardDescription>Lo que marcó, envió o registró, por hora.</CardDescription>
      </CardHeader>
      <CardContent>
        {events.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            <Sparkles aria-hidden className="size-6 text-primary" />
            {isToday ? `Todavía no hay movimientos de ${firstName} hoy.` : 'No hubo movimientos ese día.'}
          </div>
        ) : (
          <ol className="stagger relative space-y-1 before:absolute before:bottom-4 before:left-[6.375rem] before:top-4 before:w-px before:bg-border">
            {events.map((e) => {
              const look = KIND_LOOK[e.kind];
              const Icon = look.icon;
              return (
                <li key={e.key} className="relative flex items-start gap-3 rounded-lg py-2 pr-2">
                  <time dateTime={e.at} className="w-[4.5rem] shrink-0 whitespace-nowrap pt-2 text-right text-xs font-medium tabular-nums text-muted-foreground">
                    {timeFmt.format(new Date(e.at))}
                  </time>
                  <span className={cn('relative z-10 grid size-9 shrink-0 place-items-center rounded-full ring-4 ring-card', look.tone)} title={look.label}>
                    <Icon aria-hidden className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1 pt-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
                      <span className="break-words">{e.title}</span>
                      {e.tone === 'skipped' && (
                        <Badge tone="attention">
                          <CircleSlash aria-hidden className="size-3" />
                          No
                        </Badge>
                      )}
                      {e.tone === 'done' && e.kind !== 'water' && (
                        <Badge tone="success">
                          <CircleCheck aria-hidden className="size-3" />
                          Hecho
                        </Badge>
                      )}
                    </p>
                    {e.detail && <p className="break-words text-sm text-muted-foreground">{e.detail}</p>}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {extraMessages > 0 && (
          <p className="mt-2 text-sm text-muted-foreground">
            Y {extraMessages} {extraMessages === 1 ? 'mensaje más' : 'mensajes más'} en el{' '}
            <Link className="font-medium text-primary hover:underline" to="?seccion=mensajes">
              chat
            </Link>
            .
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function Pending({ items, isToday }: { items: string[]; isToday: boolean }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <CircleSlash aria-hidden className="size-4 text-attention-soft-foreground" />
          {isToday ? 'Todavía sin marcar' : 'No lo marcó'}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-wrap gap-2">
          {items.map((name, i) => (
            <li key={`${name}-${i}`}>
              <Badge tone="neutral" className="text-sm">
                {name}
              </Badge>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function PhotosCard({ clientId, photos }: { clientId: string; photos: NonNullable<ClientDayActivity['photos']> }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Camera aria-hidden className="size-4 text-primary" />
          Fotos que envió
        </CardTitle>
      </CardHeader>
      <CardContent>
        {!photos.consent ? (
          <p className="text-sm text-muted-foreground">Sin consentimiento para fotos de progreso, así que no se ven.</p>
        ) : photos.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">Ninguna este día.</p>
        ) : (
          <ul className="grid grid-cols-3 gap-2">
            {photos.items.map((p) => (
              <li key={p.id}>
                <Link to="?seccion=fotos" className="block overflow-hidden rounded-lg border transition-transform hover:scale-[1.02]">
                  <img
                    src={photoUrl({ kind: 'client', clientId }, p.id)}
                    alt={`${PHOTO_POSES[p.pose]}, ${timeFmt.format(new Date(p.createdAt))}`}
                    loading="lazy"
                    className="aspect-[3/4] w-full bg-muted object-cover"
                  />
                  <span className="block truncate px-1.5 py-1 text-xs">{PHOTO_POSES[p.pose]}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function MessagesCard({ messages }: { messages: NonNullable<ClientDayActivity['messages']> }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <MessageCircle aria-hidden className="size-4 text-primary" />
          Mensajes
        </CardTitle>
        <CardDescription>
          {messages.fromClient} {messages.fromClient === 1 ? 'suyo' : 'suyos'} · {messages.fromTeam} del equipo
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Link to="?seccion=mensajes" className="text-sm font-semibold text-primary hover:underline">
          Abrir el chat →
        </Link>
      </CardContent>
    </Card>
  );
}

function ChecklistDetail({ activity }: { activity: ClientDayActivity }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="overflow-hidden rounded-xl border bg-card">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-5 py-4 text-left font-semibold transition-colors hover:bg-muted/50"
      >
        <span className="flex items-center gap-2">
          <Utensils aria-hidden className="size-4 text-primary" />
          Detalle de comidas, suplementos y agua
        </span>
        <ChevronDown aria-hidden className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && activity.checklist && (
        <div className="animate-enter border-t bg-muted/30 p-4 sm:p-5">
          <ChecklistDayView day={activity.checklist} audience="professional" />
        </div>
      )}
    </section>
  );
}
