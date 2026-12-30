import { type CappedCount, CONSENT_KINDS, type ConsentKind, dateInZone, type TrainingClientRow } from '@sn/shared';
import { ArrowRight, ArrowUpRight, CalendarDays, Check, ClipboardCheck, Dumbbell, type LucideIcon, MessageCircle, PencilRuler, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Initials } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatTime } from '@/features/appointments/format';
import { useAgenda, useAgendaOptions, useAppointmentRequests, useServices } from '@/features/appointments/queries';
import { useClientsReport, useTeamOverview } from '@/features/reports/queries';
import { cn } from '@/lib/cn';
import { useCan } from '@/features/auth/permissions';
import { useCurrentSession } from '@/features/auth/require-session';
import { useUnreadMessages } from '@/features/messaging/queries';
import { useDataRequestCount } from '@/features/privacy/queries';
import { useConsentDocuments } from '@/features/records/queries';
import { useNewLeadCount, useSiteSettings } from '@/features/site/queries';
import { AssignSheet } from '@/features/training/assign-sheet';
import { NewRoutineSheet } from '@/features/training/new-routine-sheet';
import { useTrainingClients } from '@/features/training/queries';
import { Loading } from '@/components/loading';
import { EmptyState } from '@/components/empty-state';
import { useCountUp } from '@/features/checklist/diet-day';

interface Pending {
  key: string;
  text: string;
  to: string;
}

interface Step {
  key: string;
  title: string;
  description: string;
  to: string;
  done: boolean;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** Inicio del panel (D138): saludo, lo que espera hoy, cifras de los clientes, la agenda del día y los primeros pasos del dueño. */
export function DashboardPage() {
  const session = useCurrentSession();
  const can = useCan();
  const pending = usePending(can);
  // Quien arma rutinas y no planes alimenticios: el inicio gira alrededor de asignar entrenamiento (D158).
  const trains = can('clients.read') && can('training.routines.write') && !can('nutrition.plans.write');
  const [assigning, setAssigning] = useState<TrainingClientRow[] | null>(null);
  const [creating, setCreating] = useState(false);
  const steps = useSetupSteps(can);
  const open = steps.filter((s) => !s.done);
  const today = new Intl.DateTimeFormat('es-CR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());
  const pendingText = pending.loading
    ? 'Revisando lo pendiente…'
    : pending.items.length
      ? plural(pending.items.length, 'cosa te espera hoy.', 'cosas te esperan hoy.')
      : 'No hay nada pendiente por ahora.';

  return (
    <div className="space-y-6">
      <section className="tint-hero relative overflow-hidden rounded-3xl border p-5 shadow-soft sm:p-7">
        <span aria-hidden className="pointer-events-none absolute -right-10 -top-16 hidden size-56 rounded-full border-[22px] border-card/50 lg:block" />
        <span aria-hidden className="empty-float pointer-events-none absolute bottom-4 right-[38%] hidden size-8 rounded-full bg-peach-soft lg:block" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <Initials name={`${session.user.firstName} ${session.user.lastName}`} className="hidden size-14 text-lg ring-4 ring-card/70 sm:inline-flex" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink-muted first-letter:uppercase">{today}</p>
              <h1 className="text-2xl font-bold sm:text-3xl">Hola, {session.user.firstName}</h1>
              <p className="mt-0.5 text-ink-muted">{pendingText}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {can('clients.write') && (
              <Link to="/app/clientes/nuevo" className={buttonVariants()}>
                <UserPlus aria-hidden className="size-4" />
                Nuevo cliente
              </Link>
            )}
            {trains && (
              <>
                <Button onClick={() => setAssigning([])}>
                  <Dumbbell aria-hidden className="size-4" />
                  Asignar entrenamiento
                </Button>
                <Button variant="outline" onClick={() => setCreating(true)}>
                  <PencilRuler aria-hidden className="size-4" />
                  Nueva rutina
                </Button>
              </>
            )}
            {can('appointments.manage') && (
              <Link
                to="/app/agenda"
                className={buttonVariants({ variant: 'outline' })}
              >
                <CalendarDays aria-hidden className="size-4" />
                Ver agenda
              </Link>
            )}
          </div>
        </div>
      </section>

      <ClientStats />

      {/* Dos columnas que crecen cada una a su ritmo: lo de hoy a la izquierda y lo pendiente a la derecha. */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <div className="stagger space-y-6">
          {trains && <WithoutRoutine onAssign={(row) => setAssigning([row])} />}
          <TodayAgenda />
          <NeedsAttention />
        </div>
        <div className="stagger space-y-6">
        {pending.items.length > 0 && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle>Por atender</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2">
                {pending.items.map((p) => (
                  <li key={p.key}>
                    <Link
                      to={p.to}
                      className="group flex items-center gap-3 rounded-xl bg-muted/70 px-4 py-3 text-sm font-medium transition-colors hover:bg-secondary"
                    >
                      <span aria-hidden className="size-2 shrink-0 rounded-full bg-attention" />
                      <span className="flex-1">{p.text}</span>
                      <ArrowRight
                        aria-hidden
                        className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
        {steps.length > 0 && open.length > 0 && (
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-3">
                <CardTitle>Primeros pasos</CardTitle>
                <Badge tone="primary">
                  {steps.length - open.length} de {steps.length}
                </Badge>
              </div>
              <CardDescription>Con esto listo, el equipo puede trabajar con los clientes sin trabas.</CardDescription>
              <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                <div
                  className="h-full rounded-full bg-primary"
                  style={{
                    width: `${((steps.length - open.length) / steps.length) * 100}%`,
                  }}
                />
              </div>
            </CardHeader>
            <CardContent>
              <ul className="space-y-4">
                {steps.map((s) => (
                  <li key={s.key} className="flex gap-3 text-sm">
                    <span
                      aria-hidden="true"
                      className={cn(
                        'mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border-2',
                        s.done ? 'border-transparent bg-primary text-primary-foreground' : 'border-input',
                      )}
                    >
                      {s.done && <Check className="size-3.5" strokeWidth={3} />}
                    </span>
                    <div>
                      {s.done ? (
                        <p className="text-muted-foreground line-through">
                          {s.title} <span className="sr-only">(listo)</span>
                        </p>
                      ) : (
                        <>
                          <Link to={s.to} className="font-semibold text-primary hover:underline">
                            {s.title}
                          </Link>
                          <p className="text-muted-foreground">{s.description}</p>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
        </div>
      </div>
      {assigning && <AssignSheet clients={assigning} onClose={() => setAssigning(null)} />}
      {creating && <NewRoutineSheet onClose={() => setCreating(false)} />}
    </div>
  );
}

/** Inicio del entrenador (D158): a quién le falta rutina, para asignársela de una vez. */
function WithoutRoutine({ onAssign }: { onAssign: (row: TrainingClientRow) => void }) {
  const list = useTrainingClients({ routine: 'without' });
  const first = list.data?.pages[0];
  const rows = first?.items.slice(0, 5) ?? [];
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-3">
          <CardTitle>Sin rutina</CardTitle>
          <Link to="/app/entrenamientos" className="-m-2 rounded-lg p-2 text-sm font-semibold text-primary hover:bg-secondary">
            Ver todos
          </Link>
        </div>
        <CardDescription>Clientes que atendés y todavía no tienen entrenamiento.</CardDescription>
      </CardHeader>
      <CardContent>
        {list.error ? (
          <Alert>{list.error.message}</Alert>
        ) : list.isPending ? (
          <Loading />
        ) : rows.length === 0 ? (
          <EmptyState compact icon={Dumbbell} title="Nadie está esperando rutina" />
        ) : (
          <ul className="divide-y">
            {rows.map((r) => {
              const name = `${r.client.firstName} ${r.client.lastName}`;
              return (
                <li key={r.client.id} className="flex items-center gap-3 py-3">
                  <Initials name={name} className="size-10 text-sm" />
                  <Link to={`/app/clientes/${r.client.id}?seccion=entrenamiento`} className="min-w-0 flex-1 truncate font-semibold hover:text-primary">
                    {name}
                  </Link>
                  <Button size="sm" variant="outline" aria-label={`Asignar rutina a ${name}`} onClick={() => onAssign(r)}>
                    Asignar
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** Un número que sube desde 0 al entrar; el texto que no es número («…», «999+») se deja igual. */
function CountText({ text }: { text: string }) {
  const m = /^(\d+)(\+?)$/.exec(text);
  const n = useCountUp(m ? Number(m[1]) : 0, 700, true);
  return <>{m ? `${Math.round(n)}${m[2]}` : text}</>;
}

/** Un contador con tope: «999+» si hay más. */
function countText(c: CappedCount): string {
  return `${c.count}${c.more ? '+' : ''}`;
}

/** Resumen de los clientes en seguimiento de los últimos 7 días, desde el reporte de clientes. */
function useWeekReport(enabled: boolean) {
  return useClientsReport({ q: '', status: 'current', mine: false, days: 7 }, enabled);
}

function ClientStats() {
  const can = useCan();
  const enabled = can('clients.read');
  const overview = useTeamOverview(enabled);
  const messages = useUnreadMessages(false, can('messages.manage'));
  if (!enabled) return null;
  const data = overview.data;
  const loading = overview.isPending;
  const toReview = data?.questionnairesToReview;
  const avg = data?.adherence?.averagePct;
  return (
    <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      <Stat label="Clientes en seguimiento" value={loading || !data ? '…' : countText(data.clientsInCare)} icon={Users} to="/app/clientes" tint="tint-mint" />
      {(loading || data?.adherence) && <AdherenceStat value={avg == null ? null : Math.round(avg)} />}
      {toReview && (
        <Stat
          label="Cuestionarios por revisar"
          value={countText(toReview)}
          icon={ClipboardCheck}
          to="/app/cuestionarios"
          tint={toReview.count ? 'tint-rose' : 'tint-lilac'}
        />
      )}
      {can('messages.manage') && (
        <Stat
          label="Chats sin leer"
          value={messages.isPending ? '…' : String(messages.data ?? 0)}
          icon={MessageCircle}
          to="/app/mensajes"
          tint={messages.data ? 'tint-rose' : 'tint-peach'}
        />
      )}
    </div>
  );
}

type Tint = 'tint-mint' | 'tint-sky' | 'tint-lilac' | 'tint-peach' | 'tint-butter' | 'tint-rose';

/** Cifra del Inicio en una tarjeta pastel (D173): cada una con su color y el ícono en un círculo blanco. */
function Stat({ label, value, icon: Icon, to, tint }: { label: string; value: string; icon: LucideIcon; to: string; tint: Tint }) {
  return (
    <Link to={to} className={cn('lift-hover group block rounded-3xl border p-4 shadow-soft sm:p-5', tint)}>
      <div className="flex items-center justify-between">
        <span className="tint-chip grid size-11 place-items-center rounded-full">
          <Icon aria-hidden className="size-5" />
        </span>
        <ArrowUpRight aria-hidden className="tint-text size-4 opacity-60 transition-opacity group-hover:opacity-100" />
      </div>
      <p className="mt-3 font-display text-3xl font-bold tracking-tight tabular-nums sm:mt-4 sm:text-4xl">
        <CountText text={value} />
      </p>
      <p className="text-sm font-medium text-foreground/70">{label}</p>
    </Link>
  );
}

/** Cumplimiento promedio en un anillo verde. */
function AdherenceStat({ value }: { value: number | null }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const pct = useCountUp(value ?? 0, 900, true);
  return (
    <Link to="/app/reportes" className="tint-sky lift-hover col-span-2 flex items-center gap-4 rounded-3xl border p-4 shadow-soft sm:col-span-1 sm:p-5">
      <svg viewBox="0 0 64 64" className="size-16 shrink-0 -rotate-90" aria-hidden>
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="8" className="stroke-card" />
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          strokeWidth="8"
          strokeLinecap="round"
          className="stroke-primary"
          strokeDasharray={c}
          strokeDashoffset={c - (c * pct) / 100}
        />
      </svg>
      <div>
        <p className="font-display text-3xl font-bold tracking-tight tabular-nums sm:text-4xl">{value == null ? '—' : `${Math.round(pct)} %`}</p>
        <p className="text-sm text-muted-foreground">Cumplimiento promedio, 7 días</p>
      </div>
    </Link>
  );
}

/** Clientes con cumplimiento bajo o cuestionario sin revisar, para mirarlos primero. */
function NeedsAttention() {
  const can = useCan();
  const enabled = can('clients.read') && (can('adherence.read') || can('questionnaires.read'));
  const report = useWeekReport(enabled);
  if (!enabled) return null;
  const rows = (report.data?.pages[0]?.items ?? [])
    .filter((r) => r.questionnaire?.toReview || (r.adherence?.averagePct != null && r.adherence.averagePct < 60))
    .slice(0, 5);
  if (rows.length === 0) return null;
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>Para mirar primero</CardTitle>
        <CardDescription>Cumplimiento bajo esta semana o cuestionario sin revisar.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {rows.map((r) => {
            const name = `${r.client.firstName} ${r.client.lastName}`;
            const pct = r.adherence?.averagePct;
            return (
              <li key={r.client.id}>
                <Link to={`/app/clientes/${r.client.id}`} className="flex items-center gap-3 py-3 hover:text-primary">
                  <Initials name={name} className="size-10 text-sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{name}</span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {r.questionnaire?.toReview ? 'Cuestionario por revisar' : 'Cumplimiento bajo'}
                    </span>
                  </span>
                  {pct != null && <Badge tone={pct < 60 ? 'attention' : 'success'}>{Math.round(pct)} %</Badge>}
                </Link>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

/** Citas de hoy de la persona (las suyas como profesional). */
function TodayAgenda() {
  const can = useCan();
  const enabled = can('appointments.manage');
  const options = useAgendaOptions(enabled);
  const tz = options.data?.timezone ?? 'America/Costa_Rica';
  const day = dateInZone(tz);
  const own = options.data?.ownMembershipId;
  const agenda = useAgenda(day, day, own ? [own] : [], enabled && !!own);
  if (!enabled || !options.data || !own) return null;
  const items = (agenda.data?.appointments ?? []).filter((a) => a.status !== 'cancelled');
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-3">
          <CardTitle>Agenda de hoy</CardTitle>
          <Link to="/app/agenda" className="-m-2 rounded-lg p-2 text-sm font-semibold text-primary hover:bg-secondary">
            Ver todo
          </Link>
        </div>
      </CardHeader>
      <CardContent>
        {agenda.isPending ? (
          <Loading />
        ) : items.length === 0 ? (
          <EmptyState
            compact
            icon={CalendarDays}
            title="No tenés citas hoy"
            action={
              <Link to="/app/agenda" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                Agendar una cita
              </Link>
            }
          />
        ) : (
          <ol className="space-y-2">
            {items.map((a) => (
              <li key={a.id} className="flex gap-3 rounded-xl border p-3">
                <span className="w-20 shrink-0 font-display text-sm font-bold">{formatTime(a.startsAt, tz)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{a.clientName}</span>
                  <span className="block truncate text-sm text-muted-foreground">{a.serviceName ?? 'Cita'}</span>
                </span>
                {a.status === 'requested' && <Badge tone="warning">Por confirmar</Badge>}
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

/** Contadores de lo que espera respuesta, cada uno solo con el permiso de verlo. */
function usePending(can: (p: Parameters<ReturnType<typeof useCan>>[0]) => boolean) {
  const messages = useUnreadMessages(false, can('messages.manage'));
  const appointments = useAppointmentRequests(can('appointments.manage'));
  // El mismo contador de la tarjeta, para que los dos digan lo mismo.
  const overview = useTeamOverview(can('clients.read'));
  const leads = useNewLeadCount(can('leads.manage'));
  const requests = useDataRequestCount(can('privacy.manage'));

  const items: Pending[] = [];
  if (messages.data)
    items.push({
      key: 'messages',
      text: plural(messages.data, 'chat con mensajes sin leer', 'chats con mensajes sin leer'),
      to: '/app/mensajes',
    });
  const appts = appointments.data?.length ?? 0;
  if (appts)
    items.push({
      key: 'appointments',
      text: plural(appts, 'solicitud de cita por confirmar', 'solicitudes de cita por confirmar'),
      to: '/app/agenda',
    });
  const toReview = overview.data?.questionnairesToReview;
  if (toReview?.count) {
    const text = toReview.more ? `Más de ${toReview.count} cuestionarios por revisar` : plural(toReview.count, 'cuestionario por revisar', 'cuestionarios por revisar');
    items.push({ key: 'reviews', text, to: '/app/cuestionarios' });
  }
  if (leads.data)
    items.push({
      key: 'leads',
      text: plural(leads.data, 'persona interesada desde el sitio', 'personas interesadas desde el sitio'),
      to: '/app/interesados',
    });
  if (requests.data?.open) {
    const overdue = requests.data.overdue ? `, ${requests.data.overdue} con el plazo vencido` : '';
    items.push({
      key: 'requests',
      text: `${plural(requests.data.open, 'solicitud sobre datos abierta', 'solicitudes sobre datos abiertas')}${overdue}`,
      to: '/app/solicitudes',
    });
  }
  const loading = [messages, appointments, overview, leads, requests].some((q) => q.isLoading);
  return { items, loading };
}

/** Lo que el dueño deja listo una vez: consentimientos, servicios y sitio. Solo cuenta lo que su rol puede configurar. */
function useSetupSteps(can: (p: Parameters<ReturnType<typeof useCan>>[0]) => boolean): Step[] {
  const manage = can('organization.manage');
  const consentsOn = manage && can('consents.manage');
  const servicesOn = manage && can('appointments.manage');
  const docs = useConsentDocuments(consentsOn);
  const services = useServices(servicesOn);
  const site = useSiteSettings(manage);

  const steps: Step[] = [];
  if (consentsOn && docs.data) {
    const published = new Set(docs.data.filter((d) => d.publishedAt && !d.isPlatformTemplate).map((d) => d.kind));
    const missing = (Object.keys(CONSENT_KINDS) as ConsentKind[]).filter((k) => !published.has(k)).length;
    steps.push({
      key: 'consents',
      title: 'Publicar los textos de consentimiento',
      description: missing
        ? `Faltan ${missing} de ${Object.keys(CONSENT_KINDS).length}. Sin ellos no se pueden registrar los consentimientos del expediente, las fotos ni el apoyo con IA.`
        : '',
      to: '/app/configuracion/consentimientos',
      done: missing === 0,
    });
  }
  if (servicesOn && services.data) {
    steps.push({
      key: 'services',
      title: 'Crear los servicios para las citas',
      description: 'Con los servicios y el horario de cada profesional, los clientes pueden pedir citas desde el portal.',
      to: '/app/configuracion/servicios',
      done: services.data.length > 0,
    });
  }
  if (manage && site.data) {
    steps.push({
      key: 'site',
      title: 'Publicar el sitio de la organización',
      description: 'Una página con tus servicios y un formulario para que nuevas personas te escriban.',
      to: '/app/configuracion/sitio',
      done: !!site.data.publishedAt,
    });
  }
  return steps;
}
