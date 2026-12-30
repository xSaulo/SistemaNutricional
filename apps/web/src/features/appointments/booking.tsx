import {
  addDaysIso,
  APPOINTMENT_MODE_LABELS,
  APPOINTMENT_MODES,
  type AgendaProfessional,
  type AppointmentMode,
  dateInZone,
  type PortalAppointmentOptions,
  type Slot,
  weekdayMondayZero,
} from '@sn/shared';
import { ArrowLeft, CalendarCheck, CalendarDays, ChevronLeft, ChevronRight, Clock, LoaderCircle, MapPin, Video } from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { celebrate } from '@/components/form/celebrate';
import { ChoiceTiles } from '@/components/form/choices';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Initials } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/cn';
import { dayOf, formatDay, formatTime } from './format';
import { usePortalSlots, useRequestAppointment } from './queries';
import { EmptyState } from '@/components/empty-state';
import { CalendarX } from 'lucide-react';

const SPECIALTY_LABELS: Record<string, string> = { nutrition: 'Nutrición', training: 'Entrenamiento' };
const WEEK_HEAD = ['L', 'K', 'M', 'J', 'V', 'S', 'D'] as const;
const WEEK_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'] as const;

const monthKey = (date: string) => date.slice(0, 7);
const monthStart = (key: string) => `${key}-01`;
function shiftMonth(key: string, by: number): string {
  const [y, m] = key.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
function monthLabel(key: string): string {
  const text = new Intl.DateTimeFormat('es-CR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${monthStart(key)}T12:00:00Z`));
  return text.charAt(0).toUpperCase() + text.slice(1);
}
/** Los días del mes en semanas que empiezan el lunes; null rellena los huecos. */
function monthGrid(key: string): (string | null)[] {
  const first = monthStart(key);
  const cells: (string | null)[] = Array.from({ length: weekdayMondayZero(first) }, () => null);
  for (let d = first; monthKey(d) === key; d = addDaysIso(d, 1)) cells.push(d);
  while (cells.length % 7) cells.push(null);
  return cells;
}

function Steps({ step }: { step: 1 | 2 }) {
  const items = ['Día y hora', 'Confirmar'];
  return (
    <ol className="flex items-center gap-2 text-xs font-medium" aria-label="Pasos">
      {items.map((label, i) => {
        const n = i + 1;
        const active = n === step;
        const done = n < step;
        return (
          <li key={label} className="flex items-center gap-2" aria-current={active ? 'step' : undefined}>
            {i > 0 && <span aria-hidden className={cn('h-px w-6', done || active ? 'bg-primary' : 'bg-border')} />}
            <span
              className={cn(
                'inline-flex size-5 items-center justify-center rounded-full text-[11px]',
                active ? 'bg-primary text-primary-foreground' : done ? 'bg-accent text-accent-foreground' : 'bg-muted text-muted-foreground',
              )}
            >
              {n}
            </span>
            <span className={active ? 'text-foreground' : 'text-muted-foreground'}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Tarjeta de quién atiende: iniciales, nombre, especialidad y duración de la cita. */
function ProfessionalCard({ p, selected, onSelect, minutes }: { p: AgendaProfessional; selected: boolean; onSelect: () => void; minutes: number | null }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        'flex min-w-[13rem] flex-1 items-center gap-3 rounded-lg border p-3 text-left transition-colors',
        selected ? 'border-primary bg-ink ring-1 ring-primary' : 'hover:bg-muted',
      )}
    >
      <Initials name={p.name} className={selected ? 'bg-primary text-primary-foreground' : undefined} />
      <span className="min-w-0">
        <span className="block truncate font-medium">{p.name}</span>
        <span className="block text-xs text-muted-foreground">
          {[p.specialtyCode ? SPECIALTY_LABELS[p.specialtyCode] : null, minutes ? `Citas de ${minutes} min` : null].filter(Boolean).join(' · ') || 'Equipo de atención'}
        </span>
      </span>
    </button>
  );
}

/** Calendario del mes: los días con espacios libres se pueden tocar. */
function MonthCalendar({
  month,
  setMonth,
  minMonth,
  maxMonth,
  today,
  available,
  selected,
  onSelect,
}: {
  month: string;
  setMonth: (m: string) => void;
  minMonth: string;
  maxMonth: string;
  today: string;
  available: Map<string, number>;
  selected: string | null;
  onSelect: (day: string) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="font-medium">{monthLabel(month)}</p>
        <div className="flex gap-1">
          <Button type="button" size="sm" variant="ghost" aria-label="Mes anterior" disabled={month <= minMonth} onClick={() => setMonth(shiftMonth(month, -1))}>
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <Button type="button" size="sm" variant="ghost" aria-label="Mes siguiente" disabled={month >= maxMonth} onClick={() => setMonth(shiftMonth(month, 1))}>
            <ChevronRight className="size-4" aria-hidden />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground" aria-hidden>
        {WEEK_HEAD.map((d) => (
          <span key={d} className="py-1">
            {d}
          </span>
        ))}
      </div>
      <div key={month} className="animate-enter grid grid-cols-7 gap-1" role="group" aria-label={`Días de ${monthLabel(month)}`}>
        {monthGrid(month).map((day, i) => {
          if (!day) return <span key={`blank-${i}`} />;
          const count = available.get(day) ?? 0;
          const isSelected = day === selected;
          const n = Number(day.slice(8));
          const name = `${WEEK_NAMES[weekdayMondayZero(day)]} ${n}`;
          return (
            <button
              key={day}
              type="button"
              disabled={count === 0}
              aria-pressed={isSelected}
              aria-label={count ? `${name}, ${count} ${count === 1 ? 'espacio libre' : 'espacios libres'}` : `${name}, sin espacios`}
              onClick={() => onSelect(day)}
              className={cn(
                'relative mx-auto flex aspect-square w-full max-w-11 items-center justify-center rounded-full text-sm tabular-nums transition-colors',
                count === 0 && 'cursor-default text-muted-foreground/50',
                count > 0 && !isSelected && 'bg-secondary font-semibold text-secondary-foreground hover:bg-ink-2',
                isSelected && 'bg-primary font-semibold text-primary-foreground',
              )}
            >
              {n}
              {day === today && <span aria-hidden className={cn('absolute bottom-1 size-1 rounded-full', isSelected ? 'bg-primary-foreground' : 'bg-primary')} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Pedir una cita desde el portal, al estilo de una agenda en línea: con quién,
 * un día del calendario con espacios libres, la hora y una confirmación con el
 * resumen antes de enviar. Los espacios salen del horario de cada profesional
 * (D146) y vienen de la API.
 */
export function BookingFlow({ options, onDone }: { options: PortalAppointmentOptions; onDone: (sent: boolean) => void }) {
  const tz = options.timezone;
  const request = useRequestAppointment();
  const withSchedule = options.professionals.filter((p) => p.hasAvailability);
  const visible = options.services.filter((s) => s.isVisible);
  const [membershipId, setMembershipId] = useState(withSchedule[0]?.membershipId ?? '');
  const [serviceId, setServiceId] = useState(visible[0]?.id ?? '');
  const [day, setDay] = useState<string | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [mode, setMode] = useState<AppointmentMode>('in_person');
  const [notes, setNotes] = useState('');
  const today = dateInZone(tz, new Date());
  const last = addDaysIso(today, options.rules.maxDaysAhead);
  const slots = usePortalSlots(membershipId ? { membershipId, serviceId, from: today, to: last } : null);
  const timesRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const goTo = (next: 1 | 2) => {
    setStep(next);
    // En el celular, cada paso empieza arriba.
    requestAnimationFrame(() => topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const byDay = useMemo(() => {
    const map = new Map<string, Slot[]>();
    for (const s of slots.data?.slots ?? []) {
      const d = dayOf(s.startsAt, tz);
      map.set(d, [...(map.get(d) ?? []), s]);
    }
    return map;
  }, [slots.data, tz]);
  const counts = useMemo(() => new Map([...byDay].map(([d, list]) => [d, list.length])), [byDay]);
  const firstFree = [...byDay.keys()].sort()[0] ?? null;
  const shownDay = day && byDay.has(day) ? day : firstFree;
  const [month, setMonth] = useState(monthKey(today));
  // Al cambiar de profesional o de servicio, el calendario abre en el primer día libre.
  useEffect(() => {
    if (firstFree) setMonth(monthKey(firstFree));
  }, [firstFree, membershipId, serviceId]);

  if (withSchedule.length === 0) {
    return <p className="text-sm text-muted-foreground">Tu equipo todavía no tiene horario de atención en línea. Escribiles para coordinar la cita.</p>;
  }
  const pro = withSchedule.find((p) => p.membershipId === membershipId)!;
  const service = visible.find((s) => s.id === serviceId);
  const duration = slots.data?.durationMin ?? pro.appointmentMinutes ?? service?.durationMin ?? 60;
  const times = shownDay ? (byDay.get(shownDay) ?? []) : [];

  const choosePro = (id: string) => {
    setMembershipId(id);
    setDay(null);
    setSlot(null);
  };
  const chooseDay = (d: string) => {
    setDay(d);
    setSlot(null);
    // En el celular las horas quedan debajo del calendario.
    requestAnimationFrame(() => timesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!slot) return;
    request.mutate(
      { membershipId, serviceId: serviceId || null, startsAt: slot.startsAt, mode, notes: notes || null },
      {
        onSuccess: () => {
          celebrate({
            title: '¡Cita pedida!',
            description: `${formatDay(dayOf(slot.startsAt, tz), tz)}, ${formatTime(slot.startsAt, tz)}. Te avisamos cuando la confirmen.`,
            big: true,
          });
          onDone(true);
        },
        onError: () => {
          setSlot(null);
          goTo(1);
        },
      },
    );
  };

  if (step === 2 && slot) {
    const when = formatDay(dayOf(slot.startsAt, tz), tz);
    return (
      <form onSubmit={submit} className="animate-enter space-y-5" noValidate>
        <div ref={topRef} className="scroll-mt-24">
          <Steps step={2} />
        </div>
        <div className="rounded-lg border bg-ink p-4 text-ink-foreground">
          <div className="flex items-center gap-3">
            <Initials name={pro.name} className="bg-primary text-primary-foreground" />
            <div className="min-w-0">
              <p className="font-semibold">{pro.name}</p>
              <p className="text-sm text-ink-muted">{service ? service.name : 'Cita'}</p>
            </div>
          </div>
          <ul className="mt-4 space-y-2 text-sm">
            <li className="flex items-center gap-2">
              <CalendarDays className="size-4 shrink-0 text-ink-muted" aria-hidden /> {when}
            </li>
            <li className="flex items-center gap-2">
              <Clock className="size-4 shrink-0 text-ink-muted" aria-hidden />
              {formatTime(slot.startsAt, tz)} a {formatTime(slot.endsAt, tz)} ({duration} min)
            </li>
          </ul>
        </div>
        <FormField id="req-mode" label="¿Cómo preferís la cita?" group>
          <ChoiceTiles
            name="req-mode"
            size="sm"
            columns="grid-cols-2"
            options={APPOINTMENT_MODES.map((m) => ({
              value: m,
              label: APPOINTMENT_MODE_LABELS[m],
              icon: m === 'online' ? Video : MapPin,
              tone: m === 'online' ? 'bg-info-soft text-info-soft-foreground' : 'bg-secondary text-primary',
            }))}
            value={mode}
            onChange={setMode}
          />
        </FormField>
        <FormField id="req-notes" label="Algo que quieras contar (opcional)">
          <Textarea id="req-notes" rows={3} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </FormField>
        {request.error && <Alert>{request.error.message}</Alert>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={request.isPending}>
            {request.isPending ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <CalendarCheck className="size-4" aria-hidden />}
            Pedir la cita
          </Button>
          <Button type="button" variant="ghost" onClick={() => goTo(1)}>
            <ArrowLeft className="size-4" aria-hidden /> Cambiar la hora
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">Tu profesional confirma la solicitud y te llega un aviso.</p>
      </form>
    );
  }

  return (
    <div className="space-y-5">
      <div ref={topRef} className="scroll-mt-24">
        <Steps step={1} />
      </div>
      {request.error && <Alert>{request.error.message}</Alert>}
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Con quién</legend>
        <div className="flex flex-wrap gap-2">
          {withSchedule.map((p) => (
            <ProfessionalCard key={p.membershipId} p={p} selected={p.membershipId === membershipId} minutes={p.appointmentMinutes} onSelect={() => choosePro(p.membershipId)} />
          ))}
        </div>
      </fieldset>
      {visible.length > 1 && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Servicio</legend>
          <div className="flex flex-wrap gap-2">
            {visible.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={s.id === serviceId}
                onClick={() => {
                  setServiceId(s.id);
                  setSlot(null);
                }}
                className={cn('rounded-full border px-3 py-1.5 text-sm transition-colors', s.id === serviceId ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted')}
              >
                {pro.appointmentMinutes ? s.name : `${s.name} · ${s.durationMin ?? 60} min`}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {slots.isPending ? (
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12.5rem]">
          <div className="skeleton h-72 rounded-lg" />
          <div className="skeleton h-72 rounded-lg" />
        </div>
      ) : slots.error ? (
        <Alert>{slots.error.message}</Alert>
      ) : byDay.size === 0 ? (
        <EmptyState
          compact
          icon={CalendarX}
          title="Sin espacios libres"
          description={`${pro.name} no tiene espacios libres en los próximos ${options.rules.maxDaysAhead} días. Probá con otra persona o escribile a tu equipo.`}
        />
      ) : (
        <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_12.5rem]">
          <MonthCalendar
            month={month}
            setMonth={setMonth}
            minMonth={monthKey(today)}
            maxMonth={monthKey(last)}
            today={today}
            available={counts}
            selected={shownDay}
            onSelect={chooseDay}
          />
          <div ref={timesRef} className="space-y-2 scroll-mt-4">
            <p className="text-sm font-medium">{shownDay ? formatDay(shownDay, tz) : 'Elegí un día'}</p>
            <p className="text-xs text-muted-foreground">
              Citas de {duration} min
              {(pro.minNoticeMinutes ?? 0) > 0 && ` · con ${pro.minNoticeMinutes >= 60 ? `${Math.round(pro.minNoticeMinutes / 60)} h` : `${pro.minNoticeMinutes} min`} de anticipación`}
            </p>
            <div key={`${membershipId}-${shownDay}`} className="grid max-h-80 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-1" role="group" aria-label="Horas libres">
              {times.map((s, i) => {
                const chosen = slot?.startsAt === s.startsAt;
                return chosen ? (
                  <div key={s.startsAt} className="animate-pop col-span-2 grid grid-cols-2 gap-1.5 sm:col-span-1">
                    <span className="flex items-center justify-center whitespace-nowrap rounded-md bg-foreground px-2 py-2 text-sm font-medium text-background">{formatTime(s.startsAt, tz)}</span>
                    <Button type="button" className="h-auto px-2 py-2" onClick={() => goTo(2)}>
                      Siguiente
                    </Button>
                  </div>
                ) : (
                  <button
                    key={s.startsAt}
                    type="button"
                    style={{ animationDelay: `${Math.min(i, 10) * 20}ms` }}
                    onClick={() => setSlot(s)}
                    className="animate-enter whitespace-nowrap rounded-md border border-primary/40 px-2 py-2 text-sm font-medium text-primary transition-colors hover:border-primary hover:bg-secondary"
                  >
                    {formatTime(s.startsAt, tz)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
      <Button type="button" variant="ghost" onClick={() => onDone(false)}>
        Cancelar
      </Button>
    </div>
  );
}
