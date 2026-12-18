import { addDaysIso, type Appointment, dateInZone, mondayOf } from '@sn/shared';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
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
import { formatDay, groupByDay } from '@/features/appointments/format';
import { useAgenda, useAgendaOptions, useAppointmentRequests } from '@/features/appointments/queries';

const ALL = 'todos';

/** Agenda de la semana: citas confirmadas, solicitudes del portal y citas nuevas. */
export function AgendaPage() {
  const options = useAgendaOptions();
  const requests = useAppointmentRequests();
  const tz = options.data?.timezone ?? 'America/Costa_Rica';
  const [week, setWeek] = useState<string | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [form, setForm] = useState<{ editing?: Appointment } | null>(null);

  const thisWeek = mondayOf(dateInZone(tz));
  const from = week ?? thisWeek;
  const to = addDaysIso(from, 6);
  const professionals = options.data?.professionals ?? [];
  const selected = who ?? options.data?.ownMembershipId ?? professionals[0]?.membershipId ?? '';
  const ids = selected === ALL ? professionals.map((p) => p.membershipId) : selected ? [selected] : [];
  const agenda = useAgenda(from, to, ids, !!options.data && ids.length > 0);
  const several = ids.length > 1;

  if (options.isPending) return <p className="text-muted-foreground">Cargando…</p>;
  if (options.error) return <Alert>{options.error.message}</Alert>;
  const opts = options.data;

  const own = opts.professionals.find((p) => p.membershipId === opts.ownMembershipId);
  const days = groupByDay(agenda.data?.appointments ?? [], tz);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Agenda"
        description="Tus citas de la semana y las solicitudes que llegan del portal."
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
        <Alert tone="info">
          No tenés horario de atención, así que tus clientes no pueden pedirte citas desde el portal.{' '}
          <Link to="/app/agenda/horario" className="font-medium underline">
            Configuralo
          </Link>
          .
        </Alert>
      )}

      {form && (
        <Card>
          <CardHeader>
            <CardTitle>{form.editing ? 'Cambiar la cita' : 'Nueva cita'}</CardTitle>
            {!form.editing && <CardDescription>Queda confirmada y le avisamos al cliente si tiene acceso al portal.</CardDescription>}
          </CardHeader>
          <CardContent>
            <AppointmentForm
              key={form.editing?.id ?? 'nueva'}
              options={opts}
              editing={form.editing}
              defaultMembershipId={selected !== ALL ? selected : null}
              onDone={() => setForm(null)}
            />
          </CardContent>
        </Card>
      )}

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
        <Button variant="ghost" size="icon" aria-label="Semana anterior" onClick={() => setWeek(addDaysIso(from, -7))}>
          <ChevronLeft className="size-5" aria-hidden />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Semana siguiente" onClick={() => setWeek(addDaysIso(from, 7))}>
          <ChevronRight className="size-5" aria-hidden />
        </Button>
        <p className="px-1 font-display text-lg font-extrabold">{rangeLabel(from, to)}</p>
        <Button variant="outline" size="sm" disabled={from === thisWeek} onClick={() => setWeek(null)}>
          Hoy
        </Button>
        {opts.professionals.length > 1 && (
          <Select aria-label="Agenda de" className="ml-auto w-auto" value={selected} onChange={(e) => setWho(e.target.value)}>
            {opts.professionals.map((p) => (
              <option key={p.membershipId} value={p.membershipId}>
                {p.membershipId === opts.ownMembershipId ? `Mi agenda (${p.name})` : p.name}
              </option>
            ))}
            <option value={ALL}>Todo el equipo</option>
          </Select>
        )}
      </div>

      <WeekStrip from={from} today={dateInZone(tz)} counts={new Map(days.map(([day, items]) => [day, items.filter((a) => a.status !== 'cancelled').length]))} />

      {agenda.error && <Alert>{agenda.error.message}</Alert>}
      {agenda.isLoading ? (
        <p className="text-muted-foreground">Cargando…</p>
      ) : days.length === 0 ? (
        <EmptyState icon={CalendarDays} title="Semana libre" description="No hay citas esta semana. Podés crear una o revisar otra semana." />
      ) : (
        <div className="space-y-4">
          {days.map(([day, items]) => (
            <section key={day} id={`dia-${day}`} className="scroll-mt-24 rounded-3xl border bg-card p-4 shadow-sm sm:p-5" aria-label={formatDay(day, tz)}>
              <div className="flex items-center gap-3">
                <DayTile day={day} highlight={day === dateInZone(tz)} />
                <div>
                  <h2 className="font-display text-lg font-extrabold">{formatDay(day, tz)}</h2>
                  <p className="text-sm text-muted-foreground">{items.length === 1 ? '1 cita' : `${items.length} citas`}</p>
                </div>
              </div>
              <ul className="mt-3 divide-y">
                {items.map((a) => (
                  <AppointmentItem key={a.id} a={a} timeZone={tz} show={several ? 'both' : 'client'} manageable onEdit={(editing) => setForm({ editing })} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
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
        highlight ? 'bg-ink text-ink-foreground' : 'bg-secondary text-secondary-foreground',
      )}
    >
      <span className="text-xs font-semibold uppercase">{dayPart(day, { weekday: 'short' }).replace('.', '')}</span>
      <span className="font-display text-2xl font-extrabold leading-none">{dayPart(day, { day: 'numeric' })}</span>
      {count !== undefined && <span className="sr-only">{count === 1 ? '1 cita' : `${count} citas`}</span>}
    </div>
  );
}

/** Los siete días de la semana; los que tienen citas llevan su número y saltan a su lista. */
function WeekStrip({ from, today, counts }: { from: string; today: string; counts: Map<string, number> }) {
  const days = Array.from({ length: 7 }, (_, i) => addDaysIso(from, i));
  return (
    <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
      {days.map((day) => {
        const n = counts.get(day) ?? 0;
        const isToday = day === today;
        const body = (
          <>
            <span className="text-[0.7rem] font-semibold uppercase sm:text-xs">{dayPart(day, { weekday: 'short' }).replace('.', '')}</span>
            <span className="font-display text-xl font-extrabold leading-none sm:text-2xl">{dayPart(day, { day: 'numeric' })}</span>
            <span
              className={cn(
                'mt-0.5 grid h-5 min-w-5 place-items-center rounded-full px-1 text-[0.7rem] font-bold',
                n > 0 ? (isToday ? 'bg-accent text-accent-foreground' : 'bg-primary text-primary-foreground') : 'opacity-0',
              )}
              aria-hidden={n === 0}
            >
              {n > 0 ? n : '0'}
            </span>
          </>
        );
        const cls = cn(
          'flex flex-col items-center gap-1 rounded-2xl border py-2.5 transition-colors',
          isToday ? 'border-ink bg-ink text-ink-foreground' : 'bg-card',
          n > 0 && !isToday && 'hover:border-primary/40',
        );
        return n > 0 ? (
          <a key={day} href={`#dia-${day}`} className={cls} aria-label={`${dayPart(day, { weekday: 'long', day: 'numeric' })}: ${n === 1 ? '1 cita' : `${n} citas`}`}>
            {body}
          </a>
        ) : (
          <div key={day} className={cls}>
            {body}
          </div>
        );
      })}
    </div>
  );
}
