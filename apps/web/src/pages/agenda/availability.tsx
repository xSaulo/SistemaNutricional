import { APPOINTMENT_LENGTHS, BOOKING_NOTICE_OPTIONS, type AvailabilityWindow, dayBlocks, type LunchBreak, WEEKDAY_LABELS } from '@sn/shared';
import { Coffee, Copy, Plus, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Loading } from '@/components/loading';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useAgendaOptions, useAvailability, useSaveAvailability } from '@/features/appointments/queries';
import { fieldErrorsOf } from '@/lib/api';
import { cn } from '@/lib/cn';

interface Draft {
  windows: AvailabilityWindow[];
  appointmentMinutes: number;
  lunch: LunchBreak | null;
  minNoticeMinutes: number;
}

const DEFAULT_LUNCH: LunchBreak = { startTime: '12:00', endTime: '13:00' };
const SHORT_DAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const;

/** "08:00" → "8:00 a. m." */
function clock(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  return new Intl.DateTimeFormat('es-CR', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, 0, 1, h, m)));
}

/** 0 → «Sin anticipación», 120 → «2 horas», 1440 → «1 día». */
function noticeLabel(min: number): string {
  if (min === 0) return 'Sin anticipación';
  if (min % 1440 === 0) return min === 1440 ? '1 día' : `${min / 1440} días`;
  if (min % 60 === 0) return min === 60 ? '1 hora' : `${min / 60} horas`;
  return `${min} minutos`;
}

const lengthLabel = (min: number) => (min % 60 === 0 ? `${min / 60} h` : min > 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`);

/** Cómo queda el día elegido: las citas una detrás de otra y el almuerzo en su lugar. */
function DayPreview({ draft, title }: { draft: Draft; title: string }) {
  const firstDay = draft.windows.map((w) => w.dayOfWeek).sort((a, b) => a - b)[0] ?? 1;
  const [day, setDay] = useState(firstDay);
  const blocks = dayBlocks(draft, day, draft.appointmentMinutes);
  const perDay = WEEKDAY_LABELS.map((_, d) => dayBlocks(draft, d + 1, draft.appointmentMinutes).filter((b) => b.kind === 'appointment').length);
  const week = perDay.reduce((a, b) => a + b, 0);
  const count = perDay[day - 1] ?? 0;

  return (
    <Card className="lg:sticky lg:top-4">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          {week === 0 ? 'Todavía no hay espacios para citas.' : `${week} ${week === 1 ? 'cita' : 'citas'} a la semana, de ${lengthLabel(draft.appointmentMinutes)} cada una.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Día de la vista previa">
          {SHORT_DAYS.map((label, d) => (
            <button
              key={label}
              type="button"
              aria-pressed={day === d + 1}
              onClick={() => setDay(d + 1)}
              className={cn(
                'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                day === d + 1 ? 'border-primary bg-primary text-primary-foreground' : perDay[d] ? 'hover:bg-muted' : 'text-muted-foreground hover:bg-muted',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {blocks.length === 0 ? (
          <p className="rounded-md bg-muted px-3 py-6 text-center text-sm text-muted-foreground">El {WEEKDAY_LABELS[day - 1]!.toLowerCase()} no hay citas.</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {WEEKDAY_LABELS[day - 1]}: {count} {count === 1 ? 'cita' : 'citas'}
            </p>
            <ol key={`${day}-${draft.appointmentMinutes}`} className="max-h-[28rem] space-y-1.5 overflow-y-auto pr-1">
              {blocks.map((b, i) => (
                <li
                  key={`${b.kind}-${b.startTime}`}
                  style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }}
                  className={cn(
                    'animate-enter flex items-center justify-between rounded-md border px-3 py-2 text-sm',
                    b.kind === 'lunch' ? 'border-dashed bg-warning-soft text-warning-soft-foreground' : 'bg-secondary text-secondary-foreground',
                  )}
                >
                  <span className="font-medium tabular-nums">
                    {clock(b.startTime)} a {clock(b.endTime)}
                  </span>
                  {b.kind === 'lunch' ? (
                    <span className="flex items-center gap-1 text-xs">
                      <Coffee className="size-3.5" aria-hidden /> Almuerzo
                    </span>
                  ) : (
                    <span className="text-xs opacity-80">Libre para citas</span>
                  )}
                </li>
              ))}
            </ol>
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** Horario de atención de una persona: días y horas, almuerzo y cuánto dura cada cita (D146). */
function AvailabilityEditor({ membershipId, timezone, isOwn, name }: { membershipId: string; timezone: string; isOwn: boolean; name: string }) {
  const current = useAvailability(membershipId);
  const save = useSaveAvailability(membershipId);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setDraft(null);
    setSaved(false);
  }, [membershipId]);

  const initial = useMemo<Draft | null>(
    () =>
      current.data
        ? { windows: current.data.windows, appointmentMinutes: current.data.appointmentMinutes ?? 60, lunch: current.data.lunch, minNoticeMinutes: current.data.minNoticeMinutes ?? 0 }
        : null,
    [current.data],
  );

  if (current.isPending) return <Loading />;
  if (current.error || !initial) return <Alert>{current.error?.message ?? 'No se pudo cargar el horario.'}</Alert>;
  const value = draft ?? initial;
  // Sin duración guardada todavía, hay algo que guardar aunque no se toque nada.
  const dirty = draft !== null || current.data.appointmentMinutes === null;
  const fields = fieldErrorsOf(save.error);
  const edit = (patch: Partial<Draft>) => {
    setDraft({ ...value, ...patch });
    setSaved(false);
  };
  const setWindows = (windows: AvailabilityWindow[]) => edit({ windows });
  const changeWindow = (index: number, patch: Partial<AvailabilityWindow>) => setWindows(value.windows.map((w, i) => (i === index ? { ...w, ...patch } : w)));
  const template = value.windows[0] ?? { startTime: '08:00', endTime: '17:00' };
  const mondays = value.windows.filter((w) => w.dayOfWeek === 1);
  const lengths = [...new Set<number>([...APPOINTMENT_LENGTHS, value.appointmentMinutes])].sort((a, b) => a - b);
  const notices = [...new Set<number>([...BOOKING_NOTICE_OPTIONS, value.minNoticeMinutes])].sort((a, b) => a - b);
  const whose = isOwn ? 'tus citas' : `las citas de ${name}`;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-6">
        <Card className="animate-enter">
          <CardHeader>
            <CardTitle>Citas y almuerzo</CardTitle>
            <CardDescription>Las citas van una detrás de otra desde la hora de entrada, y en el almuerzo no se ofrece ninguna.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Cuánto dura cada cita</legend>
              <div className="flex flex-wrap gap-2">
                {lengths.map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={value.appointmentMinutes === m}
                    onClick={() => edit({ appointmentMinutes: m, windows: value.windows.map((w) => ({ ...w, slotMinutes: m })) })}
                    className={cn(
                      'rounded-md border px-3 py-1.5 text-sm transition-colors',
                      value.appointmentMinutes === m ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted',
                    )}
                  >
                    {lengthLabel(m)}
                  </button>
                ))}
              </div>
              {fields.appointmentMinutes && <p className="text-sm text-destructive">{fields.appointmentMinutes}</p>}
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Hora de almuerzo</legend>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={value.lunch !== null}
                  onChange={(e) => edit({ lunch: e.target.checked ? DEFAULT_LUNCH : null })}
                />
                Tomo un tiempo de almuerzo
              </label>
              {value.lunch && (
                <div className="animate-enter flex flex-wrap items-center gap-2">
                  <Input
                    type="time"
                    aria-label="Inicio del almuerzo"
                    className="w-32"
                    value={value.lunch.startTime}
                    onChange={(e) => edit({ lunch: { ...value.lunch!, startTime: e.target.value } })}
                  />
                  <span className="text-sm text-muted-foreground">a</span>
                  <Input
                    type="time"
                    aria-label="Fin del almuerzo"
                    className="w-32"
                    value={value.lunch.endTime}
                    onChange={(e) => edit({ lunch: { ...value.lunch!, endTime: e.target.value } })}
                  />
                  <span className="text-sm text-muted-foreground">todos los días que atiende</span>
                </div>
              )}
              {(fields['lunch.endTime'] ?? fields['lunch.startTime']) && <p className="text-sm text-destructive">{fields['lunch.endTime'] ?? fields['lunch.startTime']}</p>}
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Con cuánta anticipación se puede pedir</legend>
              <div className="flex flex-wrap gap-2">
                {notices.map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={value.minNoticeMinutes === m}
                    onClick={() => edit({ minNoticeMinutes: m })}
                    className={cn(
                      'rounded-md border px-3 py-1.5 text-sm transition-colors',
                      value.minNoticeMinutes === m ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted',
                    )}
                  >
                    {noticeLabel(m)}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {value.minNoticeMinutes === 0
                  ? 'Tus clientes pueden pedir cualquier espacio que todavía no empieza, también los de hoy.'
                  : `Tus clientes no ven los espacios que empiezan en menos de ${noticeLabel(value.minNoticeMinutes).toLowerCase()}.`}
              </p>
              {fields.minNoticeMinutes && <p className="text-sm text-destructive">{fields.minNoticeMinutes}</p>}
            </fieldset>
          </CardContent>
        </Card>

        <Card className="animate-enter">
          <CardHeader>
            <CardTitle>Días y horas</CardTitle>
            <CardDescription>Marcá los días que atendés y tu hora de entrada y de salida. Las horas son de la zona de la organización ({timezone}).</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1">
            {WEEKDAY_LABELS.map((label, d) => {
              const day = d + 1;
              const rows = value.windows.map((w, i) => ({ w, i })).filter((r) => r.w.dayOfWeek === day);
              const works = rows.length > 0;
              return (
                <div key={day} className="flex flex-col gap-2 border-b py-3 last:border-b-0 sm:flex-row sm:items-start">
                  <label className="flex w-36 shrink-0 items-center gap-2 pt-1.5 text-sm font-medium">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={works}
                      onChange={(e) =>
                        setWindows(
                          e.target.checked
                            ? [...value.windows, { dayOfWeek: day, startTime: template.startTime, endTime: template.endTime, slotMinutes: value.appointmentMinutes }]
                            : value.windows.filter((w) => w.dayOfWeek !== day),
                        )
                      }
                    />
                    {label}
                  </label>
                  <div className="flex-1 space-y-2">
                    {!works && <p className="pt-1.5 text-sm text-muted-foreground">No atiende</p>}
                    {rows.map(({ w, i }, n) => {
                      const error = fields[`windows.${i}.startTime`] ?? fields[`windows.${i}.endTime`];
                      return (
                        <div key={i} className="animate-enter space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Input type="time" aria-label={`Entrada del ${label.toLowerCase()}`} className="w-32" value={w.startTime} onChange={(e) => changeWindow(i, { startTime: e.target.value })} />
                            <span className="text-sm text-muted-foreground">a</span>
                            <Input type="time" aria-label={`Salida del ${label.toLowerCase()}`} className="w-32" value={w.endTime} onChange={(e) => changeWindow(i, { endTime: e.target.value })} />
                            {n > 0 ? (
                              <Button type="button" size="sm" variant="ghost" aria-label={`Quitar este horario del ${label.toLowerCase()}`} onClick={() => setWindows(value.windows.filter((_, j) => j !== i))}>
                                <X className="size-4" aria-hidden />
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="text-muted-foreground"
                                onClick={() => setWindows([...value.windows, { ...w, startTime: '18:00', endTime: '20:00' }])}
                              >
                                <Plus className="size-4" aria-hidden /> Otro horario
                              </Button>
                            )}
                          </div>
                          {error && <p className="text-sm text-destructive">{error}</p>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {mondays.length > 0 && (
              <div className="pt-3">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-auto whitespace-normal py-1.5 text-left"
                  onClick={() =>
                    setWindows([
                      ...value.windows.filter((w) => w.dayOfWeek === 1 || w.dayOfWeek > 5),
                      ...[2, 3, 4, 5].flatMap((dayOfWeek) => mondays.map((w) => ({ ...w, dayOfWeek }))),
                    ])
                  }
                >
                  <Copy className="size-4" aria-hidden /> Repetir el lunes de martes a viernes
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {current.data.appointmentMinutes === null && draft === null && (
          <Alert tone="info">Elegí cuánto dura cada cita y guardá: así el portal ofrece {whose} una detrás de otra.</Alert>
        )}
        {save.error && !Object.keys(fields).length && <Alert>{save.error.message}</Alert>}
        {save.error && Object.keys(fields).length > 0 && <Alert>Revisá lo que quedó marcado en rojo.</Alert>}
        {saved && <Alert tone="info">Listo, el horario quedó guardado. El portal ya ofrece estos espacios.</Alert>}
        <div className="flex gap-2">
          <Button
            disabled={save.isPending || !dirty}
            onClick={() =>
              save.mutate(
                { windows: value.windows.map((w) => ({ ...w, slotMinutes: value.appointmentMinutes })), appointmentMinutes: value.appointmentMinutes, lunch: value.lunch, minNoticeMinutes: value.minNoticeMinutes },
                {
                  onSuccess: () => {
                    setDraft(null);
                    setSaved(true);
                  },
                },
              )
            }
          >
            {save.isPending ? 'Guardando…' : 'Guardar horario'}
          </Button>
          {draft !== null && (
            <Button type="button" variant="ghost" onClick={() => setDraft(null)}>
              Deshacer los cambios
            </Button>
          )}
        </div>
      </div>
      <DayPreview draft={value} title={`Así quedan ${whose}`} />
    </div>
  );
}

export function AvailabilityPage() {
  const options = useAgendaOptions();
  const [who, setWho] = useState<string | null>(null);
  if (options.isPending) return <Loading />;
  if (options.error) return <Alert>{options.error.message}</Alert>;
  const opts = options.data;
  const selected = who ?? opts.ownMembershipId ?? opts.professionals[0]?.membershipId ?? null;
  const person = opts.professionals.find((p) => p.membershipId === selected);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Horario de atención"
        description="Tu horario, tu almuerzo y cuánto dura cada cita. Con eso tus clientes ven en el portal los espacios libres. Vos siempre podés agendar fuera de este horario."
        actions={
          <Link to="/app/agenda" className={buttonVariants({ variant: 'outline' })}>
            Volver a la agenda
          </Link>
        }
      />
      {opts.professionals.length > 1 && (
        <Select aria-label="Horario de" className="w-auto" value={selected ?? ''} onChange={(e) => setWho(e.target.value)}>
          {opts.professionals.map((p) => (
            <option key={p.membershipId} value={p.membershipId}>
              {p.membershipId === opts.ownMembershipId ? `Mi horario (${p.name})` : `Horario de ${p.name}`}
            </option>
          ))}
        </Select>
      )}
      {selected && person ? (
        <AvailabilityEditor key={selected} membershipId={selected} timezone={opts.timezone} isOwn={selected === opts.ownMembershipId} name={person.name} />
      ) : (
        <Alert tone="info">No hay profesionales activos en el equipo.</Alert>
      )}
    </div>
  );
}
