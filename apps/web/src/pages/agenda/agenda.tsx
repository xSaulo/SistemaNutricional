import { addDaysIso, type Appointment, availableSlots, bookingDuration, dateInZone, mondayOf, scheduleWindows, zonedDateTimeToUtc } from '@sn/shared';
import { CalendarDays, ChevronLeft, ChevronRight, Coffee, Plus } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/cn';
import { AppointmentForm } from '@/features/appointments/appointment-form';
import { AppointmentItem } from '@/features/appointments/appointment-item';
import { dayOf, formatDay, formatTime, groupByDay } from '@/features/appointments/format';
import { useAgenda, useAgendaOptions, useAppointmentRequests, useAvailability } from '@/features/appointments/queries';
import { Loading } from '@/components/loading';
import { useCan } from '@/features/auth/permissions';
import { useConsultationLinks } from '@/features/records/queries';

const ALL = 'todos';
const OPEN = new Set(['requested', 'confirmed']);
const hhmmIn = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

type Row =
  | { kind: 'appointment'; at: number; a: Appointment }
  | { kind: 'free'; at: number; startsAt: string; endsAt: string }
  | { kind: 'lunch'; at: number; startTime: string; endTime: string };

/** Agenda de la semana: citas confirmadas, solicitudes del portal y citas nuevas. */
export function AgendaPage() {
  const options = useAgendaOptions();
  const requests = useAppointmentRequests();
  const tz = options.data?.timezone ?? 'America/Costa_Rica';
  const [week, setWeek] = useState<string | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [form, setForm] = useState<{ editing?: Appointment; date?: string; time?: string } | null>(null);
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const [view, setView] = useState<'dia' | 'semana'>('dia');
  const formRef = useRef<HTMLDivElement>(null);

  const thisWeek = mondayOf(dateInZone(tz));
  const from = week ?? thisWeek;
  const to = addDaysIso(from, 6);
  const professionals = options.data?.professionals ?? [];
  const selected = who ?? options.data?.ownMembershipId ?? professionals[0]?.membershipId ?? '';
  const ids = selected === ALL ? professionals.map((p) => p.membershipId) : selected ? [selected] : [];
  const agenda = useAgenda(from, to, ids, !!options.data && ids.length > 0);
  const several = ids.length > 1;
  // Con una sola persona, sus espacios libres salen de su horario (D146) y de sus citas abiertas.
  const availability = useAvailability(!several && selected && selected !== ALL ? selected : null);
  const today = dateInZone(tz);
  const day = pickedDay && pickedDay >= from && pickedDay <= to ? pickedDay : today >= from && today <= to ? today : from;
  const free = useMemo(() => {
    const schedule = availability.data;
    if (several || !schedule) return [];
    const busy = (agenda.data?.appointments ?? [])
      .filter((a) => a.membershipId === selected && OPEN.has(a.status))
      .map((a) => ({ startsAt: new Date(a.startsAt), endsAt: new Date(a.endsAt) }));
    return availableSlots({
      windows: scheduleWindows(schedule),
      busy,
      from,
      to,
      durationMin: bookingDuration(schedule.appointmentMinutes, null),
      timeZone: tz,
      now: new Date(),
      minNoticeHours: 0,
      maxDaysAhead: 3650,
    }).map((s) => ({ startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString() }));
  }, [availability.data, agenda.data, several, selected, from, to, tz]);
  // Consulta desde la cita (D157): las citas del día elegido que ya tienen la suya.
  const can = useCan();
  const consults = can('records.write');
  const links = useConsultationLinks(
    (agenda.data?.appointments ?? []).filter((a) => dayOf(a.startsAt, tz) === day).map((a) => a.id),
    consults,
  );

  if (options.isPending) return <Loading />;
  if (options.error) return <Alert>{options.error.message}</Alert>;
  const opts = options.data;

  const own = opts.professionals.find((p) => p.membershipId === opts.ownMembershipId);
  const days = groupByDay(agenda.data?.appointments ?? [], tz);
  const freeByDay = new Map(groupByDay(free, tz).map(([d, list]) => [d, list.length]));
  const dayAppointments = days.find(([d]) => d === day)?.[1] ?? [];
  const lunch = availability.data?.lunch ?? null;
  const works = !several && (availability.data?.windows ?? []).some((w) => w.dayOfWeek === ((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7) + 1);
  const rows: Row[] = [
    ...dayAppointments.map((a): Row => ({ kind: 'appointment', at: Date.parse(a.startsAt), a })),
    ...free.filter((s) => dayOf(s.startsAt, tz) === day).map((s): Row => ({ kind: 'free', at: Date.parse(s.startsAt), ...s })),
    ...(works && lunch ? [{ kind: 'lunch', at: zonedDateTimeToUtc(day, lunch.startTime, tz).getTime(), ...lunch } as Row] : []),
  ].sort((a, b) => a.at - b.at);
  const dayFree = rows.filter((r) => r.kind === 'free').length;
  const bookFree = (startsAt: string) => {
    setForm({ date: day, time: hhmmIn(startsAt, tz) });
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Agenda"
        description="Tocá un día para ver sus citas y los espacios libres de tu horario. Arriba llegan las solicitudes del portal."
        actions={
          <>
            <Link to="/app/agenda/horario" className={buttonVariants({ variant: 'outline' })}>
              Horario de atención
            </Link>
            {opts.professionals.length > 0 && !form && <Button onClick={() => setForm({})}>Nueva cita</Button>}
          </>
        }
      />

      {opts.professionals.length === 0 && (
        <Alert tone="info">Todavía no hay profesionales activos en el equipo. Las citas son con alguien que atiende (no con el rol de asistente).</Alert>
      )}
      {own && !own.hasAvailability && (
        <Alert tone="warning">
          No tenés horario de atención, así que tus clientes no pueden pedirte citas desde el portal.{' '}
          <Link to="/app/agenda/horario" className="font-medium underline">
            Configuralo
          </Link>
          .
        </Alert>
      )}

      <div ref={formRef} className="scroll-mt-24">
        {form && (
          <AppointmentForm
            key={form.editing?.id ?? `nueva-${form.date ?? ''}-${form.time ?? ''}`}
            options={opts}
            editing={form.editing}
            defaultMembershipId={selected !== ALL ? selected : null}
            defaultDate={form.date}
            defaultTime={form.time}
            onDone={() => setForm(null)}
          />
        )}
      </div>

      {requests.data && requests.data.length > 0 && (
        <Card className="border-attention/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Solicitudes por confirmar
              <span className="grid min-w-6 place-items-center rounded-full bg-attention px-1.5 text-xs font-bold text-attention-foreground">{requests.data.length}</span>
            </CardTitle>
            <CardDescription>Las pidieron tus clientes desde el portal. Al confirmar o rechazar, le avisamos a la persona.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {requests.data.map((a) => (
                <AppointmentItem key={a.id} a={a} timeZone={tz} show={opts.professionals.length > 1 ? 'both' : 'client'} manageable withDate onEdit={(editing) => setForm({ editing })} />
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-2 shadow-sm">
        <Button variant="ghost" size="icon" aria-label="Semana anterior" onClick={() => {
            setWeek(addDaysIso(from, -7));
            setPickedDay(null);
          }}>
          <ChevronLeft className="size-5" aria-hidden />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Semana siguiente" onClick={() => {
            setWeek(addDaysIso(from, 7));
            setPickedDay(null);
          }}>
          <ChevronRight className="size-5" aria-hidden />
        </Button>
        <p className="px-1 font-display text-lg font-bold">{rangeLabel(from, to)}</p>
        <Button variant="outline" size="sm" disabled={from === thisWeek} onClick={() => {
            setWeek(null);
            setPickedDay(null);
          }}>
          Hoy
        </Button>
        <div className="ml-auto hidden items-center rounded-xl bg-muted p-1 lg:flex" role="group" aria-label="Vista de la agenda">
          {(['dia', 'semana'] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={cn(
                'min-h-9 rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                view === v ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {v === 'dia' ? 'Día' : 'Semana'}
            </button>
          ))}
        </div>
        {opts.professionals.length > 1 && (
          <Select aria-label="Agenda de" className="w-auto lg:ml-0 ml-auto" value={selected} onChange={(e) => setWho(e.target.value)}>
            {opts.professionals.map((p) => (
              <option key={p.membershipId} value={p.membershipId}>
                {p.membershipId === opts.ownMembershipId ? `Mi agenda (${p.name})` : p.name}
              </option>
            ))}
            <option value={ALL}>Todo el equipo</option>
          </Select>
        )}
      </div>

      {view === 'semana' && (
        <div className="hidden lg:block">
          {agenda.isLoading ? (
            <Loading />
          ) : (
            <WeekGrid
              from={from}
              today={today}
              timeZone={tz}
              appointments={agenda.data?.appointments ?? []}
              free={free}
              lunch={!several ? lunch : null}
              workDays={new Set((several ? [] : (availability.data?.windows ?? [])).map((w) => w.dayOfWeek))}
              several={several}
              onOpenDay={(d) => {
                setPickedDay(d);
                setView('dia');
              }}
              onBook={(d, startsAt) => {
                setForm({ date: d, time: hhmmIn(startsAt, tz) });
                requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
              }}
            />
          )}
        </div>
      )}

      <div className={cn('space-y-6', view === 'semana' && 'lg:hidden')}>
      <WeekStrip
        from={from}
        today={today}
        selected={day}
        onSelect={setPickedDay}
        counts={new Map(days.map(([d, items]) => [d, items.filter((a) => a.status !== 'cancelled').length]))}
        free={freeByDay}
      />

      {agenda.error && <Alert>{agenda.error.message}</Alert>}
      {agenda.isLoading ? (
        <Loading />
      ) : (
        <section key={day} className="animate-enter rounded-xl border bg-card p-4 shadow-sm sm:p-5" aria-label={formatDay(day, tz)}>
          <div className="flex items-center gap-3">
            <DayTile day={day} highlight={day === today} />
            <div>
              <h2 className="font-display text-lg font-bold">{formatDay(day, tz)}</h2>
              <p className="text-sm text-muted-foreground">
                {[
                  dayAppointments.length === 1 ? '1 cita' : `${dayAppointments.length} citas`,
                  !several && availability.data ? (dayFree === 1 ? '1 espacio libre' : `${dayFree} espacios libres`) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>
          {rows.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                icon={CalendarDays}
                title="Día libre"
                description={
                  several
                    ? 'No hay citas este día. Elegí una persona para ver sus espacios libres.'
                    : works
                      ? 'No quedan espacios libres ni hay citas este día.'
                      : 'No hay citas y este día no está en el horario de atención.'
                }
              />
            </div>
          ) : (
            <ul className="mt-3 divide-y">
              {rows.map((r) =>
                r.kind === 'appointment' ? (
                  <AppointmentItem
                    key={r.a.id}
                    a={r.a}
                    timeZone={tz}
                    show={several ? 'both' : 'client'}
                    manageable
                    onEdit={(editing) => setForm({ editing })}
                    consultation={consults && links.isSuccess ? (links.data.get(r.a.id) ?? null) : undefined}
                  />
                ) : r.kind === 'free' ? (
                  <li key={`libre-${r.startsAt}`} className="flex items-center gap-3 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium tabular-nums">
                        {formatTime(r.startsAt, tz)} a {formatTime(r.endsAt, tz)}
                      </span>
                      <span className="text-xs text-muted-foreground">Espacio libre</span>
                    </span>
                    <Button size="sm" variant="outline" onClick={() => bookFree(r.startsAt)} aria-label={`Agendar a las ${formatTime(r.startsAt, tz)}`}>
                      <Plus className="size-4" aria-hidden /> Agendar
                    </Button>
                  </li>
                ) : (
                  <li key="almuerzo" className="flex items-center gap-2 py-2.5 text-sm text-warning-soft-foreground">
                    <span className="flex items-center gap-1.5 rounded-md bg-warning-soft px-2 py-1">
                      <Coffee className="size-4" aria-hidden /> Almuerzo, {formatTime(zonedDateTimeToUtc(day, r.startTime, tz).toISOString(), tz)} a{' '}
                      {formatTime(zonedDateTimeToUtc(day, r.endTime, tz).toISOString(), tz)}
                    </span>
                  </li>
                ),
              )}
            </ul>
          )}
        </section>
      )}
      </div>
    </div>
  );
}

const STATUS_LOOK: Record<string, string> = {
  confirmed: 'border-primary bg-secondary text-secondary-foreground',
  requested: 'border-warning-soft-foreground bg-warning-soft text-warning-soft-foreground',
  completed: 'border-muted-foreground/40 bg-muted text-muted-foreground',
  no_show: 'border-attention bg-attention-soft text-attention-soft-foreground',
};
const HOUR_PX = 52;

/**
 * La semana de un vistazo (computadora): una columna por día con las citas a su
 * hora, los espacios libres para agendar con un toque y el almuerzo. Tocar una
 * cita abre ese día en la vista por día, donde se maneja.
 */
function WeekGrid({
  from,
  today,
  timeZone,
  appointments,
  free,
  lunch,
  workDays,
  several,
  onOpenDay,
  onBook,
}: {
  from: string;
  today: string;
  timeZone: string;
  appointments: Appointment[];
  free: { startsAt: string; endsAt: string }[];
  lunch: { startTime: string; endTime: string } | null;
  workDays: Set<number>;
  several: boolean;
  onOpenDay: (day: string) => void;
  onBook: (day: string, startsAt: string) => void;
}) {
  const days = Array.from({ length: 7 }, (_, i) => addDaysIso(from, i));
  const minutesOf = (iso: string) => {
    const [h, m] = hhmmIn(iso, timeZone).split(':').map(Number);
    return h! * 60 + m!;
  };
  const shown = appointments.filter((a) => a.status !== 'cancelled');
  const ranges = [...shown, ...free].map((x) => [minutesOf(x.startsAt), Math.max(minutesOf(x.endsAt), minutesOf(x.startsAt) + 15)] as const);
  const startH = Math.min(7, ...ranges.map(([a]) => Math.floor(a / 60)));
  const endH = Math.max(18, ...ranges.map(([, b]) => Math.ceil(b / 60)));
  const hours = Array.from({ length: endH - startH }, (_, i) => startH + i);
  const top = (min: number) => ((min - startH * 60) / 60) * HOUR_PX;
  const toMin = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    return h! * 60 + m!;
  };
  const now = new Date();
  const nowMin = minutesOf(now.toISOString());

  return (
    <section aria-label="Semana" className="animate-enter overflow-hidden rounded-xl border bg-card shadow-sm">
      <div className="grid grid-cols-[4.75rem_repeat(7,minmax(0,1fr))] border-b">
        <div />
        {days.map((d) => {
          const n = shown.filter((a) => dayOf(a.startsAt, timeZone) === d).length;
          return (
            <button
              key={d}
              type="button"
              onClick={() => onOpenDay(d)}
              className={cn(
                'flex flex-col items-center gap-0.5 border-l py-2.5 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                d === today && 'bg-secondary',
              )}
              aria-label={`${dayPart(d, { weekday: 'long', day: 'numeric' })}${d === today ? ', hoy' : ''}, ${n === 1 ? '1 cita' : `${n} citas`}. Ver el día`}
            >
              <span className={cn('text-xs font-semibold uppercase', d === today ? 'text-primary' : 'text-muted-foreground')}>
                {dayPart(d, { weekday: 'short' }).replace('.', '')}
              </span>
              <span className={cn('grid size-8 place-items-center rounded-full font-display text-lg font-bold', d === today && 'bg-primary text-primary-foreground')}>
                {dayPart(d, { day: 'numeric' })}
              </span>
            </button>
          );
        })}
      </div>
      <div className="relative grid grid-cols-[4.75rem_repeat(7,minmax(0,1fr))]" style={{ height: hours.length * HOUR_PX }}>
        <div className="relative">
          {hours.map((h) => (
            <span key={h} className="absolute right-2 -translate-y-2 whitespace-nowrap text-[11px] tabular-nums text-muted-foreground" style={{ top: (h - startH) * HOUR_PX }}>
              {h === startH ? '' : formatTime(zonedDateTimeToUtc(from, `${String(h).padStart(2, '0')}:00`, timeZone).toISOString(), timeZone)}
            </span>
          ))}
        </div>
        {days.map((d) => {
          const weekday = ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
          const dayFree = free.filter((s) => dayOf(s.startsAt, timeZone) === d);
          const dayAppts = shown.filter((a) => dayOf(a.startsAt, timeZone) === d);
          return (
            <div key={d} className={cn('relative border-l', d === today && 'bg-secondary/30')}>
              {hours.map((h) => (
                <div key={h} aria-hidden className="absolute inset-x-0 border-t border-dashed border-border/70" style={{ top: (h - startH) * HOUR_PX }} />
              ))}
              {lunch && workDays.has(weekday) && (
                <div
                  className="absolute inset-x-1 flex items-start gap-1 overflow-hidden rounded-md bg-warning-soft/60 px-1.5 py-1 text-[11px] font-medium text-warning-soft-foreground"
                  style={{ top: top(toMin(lunch.startTime)), height: top(toMin(lunch.endTime)) - top(toMin(lunch.startTime)) }}
                >
                  <Coffee aria-hidden className="mt-px size-3 shrink-0" /> Almuerzo
                </div>
              )}
              {dayFree.map((f) => (
                <button
                  key={f.startsAt}
                  type="button"
                  onClick={() => onBook(d, f.startsAt)}
                  aria-label={`Agendar el ${dayPart(d, { weekday: 'long', day: 'numeric' })} a las ${formatTime(f.startsAt, timeZone)}`}
                  className="group absolute inset-x-1 flex items-center justify-center rounded-md border border-dashed border-primary/30 text-[11px] font-semibold text-primary opacity-70 transition hover:bg-secondary hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  style={{ top: top(minutesOf(f.startsAt)) + 1, height: Math.max(18, top(minutesOf(f.endsAt)) - top(minutesOf(f.startsAt)) - 2) }}
                >
                  <Plus aria-hidden className="size-3.5" />
                  <span className="sr-only group-hover:not-sr-only group-focus-visible:not-sr-only">Agendar</span>
                </button>
              ))}
              {dayAppts.map((a) => {
                const t = top(minutesOf(a.startsAt));
                const h = Math.max(22, top(minutesOf(a.endsAt)) - t - 2);
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => onOpenDay(d)}
                    title={`${formatTime(a.startsAt, timeZone)} · ${a.clientName}${a.serviceName ? ` · ${a.serviceName}` : ''}`}
                    className={cn(
                      'absolute inset-x-1 overflow-hidden rounded-md border-l-4 px-1.5 py-1 text-left text-[11px] leading-tight shadow-sm transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      STATUS_LOOK[a.status] ?? STATUS_LOOK.confirmed,
                    )}
                    style={{ top: t + 1, height: h }}
                  >
                    <span className="block font-semibold tabular-nums">{formatTime(a.startsAt, timeZone)}</span>
                    <span className="block truncate font-semibold">{a.clientName}</span>
                    {h > 44 && <span className="block truncate opacity-80">{several ? a.professionalName : (a.serviceName ?? (a.status === 'requested' ? 'Por confirmar' : ''))}</span>}
                  </button>
                );
              })}
              {d === today && nowMin >= startH * 60 && nowMin <= endH * 60 && (
                <div aria-hidden className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-attention" style={{ top: top(nowMin) }}>
                  <span className="absolute -left-1 -top-1 size-2.5 rounded-full bg-attention" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

const dayPart = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-CR', { ...options, timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));

/** "14 al 20 de diciembre" o "28 de diciembre al 3 de enero". */
function rangeLabel(from: string, to: string): string {
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  const start = sameMonth ? dayPart(from, { day: 'numeric' }) : dayPart(from, { day: 'numeric', month: 'long' });
  return `${start} al ${dayPart(to, { day: 'numeric', month: 'long' })}`;
}

/** Cuadro con el día de la semana y el número. */
function DayTile({ day, highlight, count }: { day: string; highlight?: boolean; count?: number }) {
  return (
    <div
      className={cn(
        'flex w-14 shrink-0 flex-col items-center rounded-2xl px-2 py-1.5',
        highlight ? 'bg-primary text-primary-foreground' : 'bg-secondary text-secondary-foreground',
      )}
    >
      <span className="text-xs font-semibold uppercase">{dayPart(day, { weekday: 'short' }).replace('.', '')}</span>
      <span className="font-display text-2xl font-bold leading-none">{dayPart(day, { day: 'numeric' })}</span>
      {count !== undefined && <span className="sr-only">{count === 1 ? '1 cita' : `${count} citas`}</span>}
    </div>
  );
}

/** Los siete días de la semana: tocar uno muestra su agenda. Lleva las citas en número y un punto si quedan espacios libres. */
function WeekStrip({
  from,
  today,
  selected,
  onSelect,
  counts,
  free,
}: {
  from: string;
  today: string;
  selected: string;
  onSelect: (day: string) => void;
  counts: Map<string, number>;
  free: Map<string, number>;
}) {
  const days = Array.from({ length: 7 }, (_, i) => addDaysIso(from, i));
  return (
    <div className="grid grid-cols-7 gap-1.5 sm:gap-2" role="group" aria-label="Días de la semana">
      {days.map((day) => {
        const n = counts.get(day) ?? 0;
        const f = free.get(day) ?? 0;
        const isToday = day === today;
        const isSelected = day === selected;
        const label = [
          dayPart(day, { weekday: 'long', day: 'numeric' }),
          isToday ? 'hoy' : null,
          n === 1 ? '1 cita' : `${n} citas`,
          f ? (f === 1 ? '1 espacio libre' : `${f} espacios libres`) : null,
        ]
          .filter(Boolean)
          .join(', ');
        return (
          <button
            key={day}
            type="button"
            aria-pressed={isSelected}
            aria-label={label}
            onClick={() => onSelect(day)}
            className={cn(
              'relative flex flex-col items-center gap-1 rounded-2xl border py-2.5 transition-colors',
              isSelected ? 'border-primary bg-primary text-primary-foreground shadow-sm' : isToday ? 'border-primary/40 bg-secondary hover:border-primary' : 'bg-card hover:border-primary/40',
            )}
          >
            <span className="text-[0.7rem] font-semibold uppercase sm:text-xs">{dayPart(day, { weekday: 'short' }).replace('.', '')}</span>
            <span className="font-display text-xl font-bold leading-none sm:text-2xl">{dayPart(day, { day: 'numeric' })}</span>
            <span
              className={cn(
                'mt-0.5 grid h-5 min-w-5 place-items-center rounded-full px-1 text-[0.7rem] font-bold',
                n === 0 && 'opacity-0',
                isSelected ? 'bg-primary-foreground text-primary' : 'bg-primary text-primary-foreground',
              )}
              aria-hidden
            >
              {n}
            </span>
            {f > 0 && <span aria-hidden className={cn('absolute right-2 top-2 size-1.5 rounded-full', isSelected ? 'bg-primary-foreground' : 'bg-accent')} />}
          </button>
        );
      })}
    </div>
  );
}
