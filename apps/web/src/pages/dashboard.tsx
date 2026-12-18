import { CONSENT_KINDS, type ConsentKind, dateInZone } from '@sn/shared';
import { ArrowRight, ArrowUpRight, CalendarDays, Check, ClipboardCheck, type LucideIcon, MessageCircle, UserPlus, Users } from 'lucide-react';
import { Link } from 'react-router';
import { Initials } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatTime } from '@/features/appointments/format';
import { useAgenda, useAgendaOptions, useAppointmentRequests, useServices } from '@/features/appointments/queries';
import { useClientsReport } from '@/features/reports/queries';
import { cn } from '@/lib/cn';
import { useCan } from '@/features/auth/permissions';
import { useCurrentSession } from '@/features/auth/require-session';
import { useUnreadMessages } from '@/features/messaging/queries';
import { useDataRequestCount } from '@/features/privacy/queries';
import { useQuestionnaireReviews } from '@/features/questionnaires/queries';
import { useConsentDocuments } from '@/features/records/queries';
import { useNewLeadCount, useSiteSettings } from '@/features/site/queries';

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
      <section className="relative overflow-hidden rounded-3xl bg-primary p-6 text-primary-foreground sm:p-8">
        <PulseLine />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-xl">
            <p className="text-sm font-medium text-primary-foreground/80 first-letter:uppercase">{today}</p>
            <h1 className="mt-1 text-3xl font-extrabold sm:text-4xl">Hola, {session.user.firstName}</h1>
            <p className="mt-2 text-lg text-primary-foreground/90">{pendingText}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {can('clients.write') && (
              <Link to="/app/clientes/nuevo" className={buttonVariants({ variant: 'accent' })}>
                <UserPlus aria-hidden className="size-4" />
                Nuevo cliente
              </Link>
            )}
            {can('appointments.manage') && (
              <Link
                to="/app/agenda"
                className={cn(buttonVariants({ variant: 'ghost' }), 'bg-primary-foreground/12 text-primary-foreground hover:bg-primary-foreground/20')}
              >
                <CalendarDays aria-hidden className="size-4" />
                Ver agenda
              </Link>
            )}
          </div>
        </div>
      </section>

      <ClientStats />

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <TodayAgenda />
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
        <NeedsAttention />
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
                        s.done ? 'border-transparent bg-accent text-accent-foreground' : 'border-input',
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
  );
}

/** Línea de pulso decorativa del saludo. */
function PulseLine() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 600 120"
      preserveAspectRatio="none"
      className="pointer-events-none absolute -bottom-8 -right-10 h-28 w-[38rem] max-w-none opacity-25"
    >
      <path
        d="M0 80 H200 L230 80 L250 30 L275 110 L300 55 L320 80 H600"
        fill="none"
        stroke="currentColor"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-accent"
      />
    </svg>
  );
}

/** Resumen de los clientes en seguimiento de los últimos 7 días, desde el reporte de clientes. */
function useWeekReport(enabled: boolean) {
  return useClientsReport({ q: '', status: 'current', mine: false, days: 7 }, enabled);
}

function ClientStats() {
  const can = useCan();
  const enabled = can('clients.read') && (can('measurements.read') || can('adherence.read') || can('questionnaires.read'));
  const report = useWeekReport(enabled);
  const messages = useUnreadMessages(false, can('messages.manage'));
  if (!enabled) return null;
  const first = report.data?.pages[0];
  const rows = first?.items ?? [];
  const more = !!first?.nextCursor;
  const withPct = rows.filter((r) => r.adherence?.averagePct != null);
  const avg = withPct.length ? Math.round(withPct.reduce((t, r) => t + (r.adherence!.averagePct ?? 0), 0) / withPct.length) : null;
  const toReview = rows.filter((r) => r.questionnaire?.toReview).length;
  const loading = report.isPending;
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      <Stat label="Clientes en seguimiento" value={loading ? '…' : `${rows.length}${more ? '+' : ''}`} icon={Users} to="/app/clientes" />
      <AdherenceStat value={loading ? null : avg} />
      {first?.sections.questionnaire && (
        <Stat
          label="Cuestionarios por revisar"
          value={loading ? '…' : String(toReview)}
          icon={ClipboardCheck}
          to="/app/cuestionarios"
          tone={toReview ? 'attention' : undefined}
        />
      )}
      {can('messages.manage') && (
        <Stat
          label="Chats sin leer"
          value={messages.isPending ? '…' : String(messages.data ?? 0)}
          icon={MessageCircle}
          to="/app/mensajes"
          tone={messages.data ? 'attention' : undefined}
        />
      )}
    </div>
  );
}

function Stat({ label, value, icon: Icon, to, tone }: { label: string; value: string; icon: LucideIcon; to: string; tone?: 'attention' }) {
  return (
    <Link to={to} className="group block rounded-2xl border bg-card p-4 transition-colors hover:border-primary/40 sm:p-5">
      <div className="flex items-center justify-between">
        <span
          className={cn(
            'grid size-10 place-items-center rounded-xl',
            tone ? 'bg-attention-soft text-attention-soft-foreground' : 'bg-secondary text-secondary-foreground',
          )}
        >
          <Icon aria-hidden className="size-5" />
        </span>
        <ArrowUpRight aria-hidden className="size-4 text-muted-foreground transition-colors group-hover:text-primary" />
      </div>
      <p className="mt-3 font-display text-3xl font-extrabold tracking-tight sm:mt-4 sm:text-4xl">{value}</p>
      <p className="text-sm text-muted-foreground">{label}</p>
    </Link>
  );
}

/** Cumplimiento promedio en un anillo, sobre tinta. */
function AdherenceStat({ value }: { value: number | null }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const pct = value ?? 0;
  return (
    <Link to="/app/reportes" className="col-span-2 flex items-center gap-4 rounded-2xl bg-ink p-4 text-ink-foreground transition-colors hover:bg-ink-2 sm:col-span-1 sm:p-5">
      <svg viewBox="0 0 64 64" className="size-16 shrink-0 -rotate-90" aria-hidden>
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="8" className="stroke-ink-3" />
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          strokeWidth="8"
          strokeLinecap="round"
          className="stroke-accent"
          strokeDasharray={c}
          strokeDashoffset={c - (c * pct) / 100}
        />
      </svg>
      <div>
        <p className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">{value == null ? '—' : `${value} %`}</p>
        <p className="text-sm text-ink-muted">Cumplimiento promedio, 7 días</p>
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
          <Link to="/app/agenda" className="text-sm font-semibold text-primary hover:underline">
            Ver todo
          </Link>
        </div>
      </CardHeader>
      <CardContent>
        {agenda.isPending ? (
          <p className="text-sm text-muted-foreground">Cargando…</p>
        ) : items.length === 0 ? (
          <div className="rounded-xl bg-muted/70 px-4 py-6 text-center text-sm text-muted-foreground">No tenés citas hoy.</div>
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
  const reviews = useQuestionnaireReviews(can('questionnaires.read'));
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
  const firstPage = reviews.data?.pages[0];
  if (firstPage?.items.length) {
    const n = firstPage.items.length;
    const text = firstPage.nextCursor ? `Más de ${n} cuestionarios por revisar` : plural(n, 'cuestionario por revisar', 'cuestionarios por revisar');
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
  const loading = [messages, appointments, reviews, leads, requests].some((q) => q.isLoading);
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
