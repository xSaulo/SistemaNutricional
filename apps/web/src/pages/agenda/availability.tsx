import { type AvailabilityWindow, WEEKDAY_LABELS } from '@sn/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useAgendaOptions, useAvailability, useSaveAvailability } from '@/features/appointments/queries';
import { fieldErrorsOf } from '@/lib/api';

const STEPS = [15, 20, 30, 45, 60, 90];

/** Horario de atención semanal de un profesional: con él, el portal ofrece espacios libres. */
function AvailabilityEditor({ membershipId, timezone }: { membershipId: string; timezone: string }) {
  const current = useAvailability(membershipId);
  const save = useSaveAvailability(membershipId);
  const [windows, setWindows] = useState<AvailabilityWindow[] | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setWindows(null);
    setSaved(false);
  }, [membershipId]);

  if (current.isPending) return <p className="text-muted-foreground">Cargando…</p>;
  if (current.error) return <Alert>{current.error.message}</Alert>;
  const list = windows ?? current.data.windows;
  const fields = fieldErrorsOf(save.error);
  const edit = (next: AvailabilityWindow[]) => {
    setWindows(next);
    setSaved(false);
  };
  const change = (index: number, patch: Partial<AvailabilityWindow>) => edit(list.map((w, i) => (i === index ? { ...w, ...patch } : w)));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Horario semanal</CardTitle>
        <CardDescription>
          Cada horario ofrece citas que empiezan cada tantos minutos y terminan antes de la hora de salida. Las horas son de la zona de la organización ({timezone}).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {WEEKDAY_LABELS.map((label, d) => {
          const day = d + 1;
          const rows = list.map((w, i) => ({ w, i })).filter((r) => r.w.dayOfWeek === day);
          return (
            <div key={day} className="space-y-2 border-b pb-3 last:border-b-0">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium">{label}</p>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    const last = rows[rows.length - 1]?.w;
                    edit([...list, last ? { ...last, startTime: '14:00', endTime: '17:00' } : { dayOfWeek: day, startTime: '08:00', endTime: '12:00', slotMinutes: 30 }]);
                  }}
                >
                  Agregar horario
                </Button>
              </div>
              {rows.length === 0 && <p className="text-sm text-muted-foreground">No atiende.</p>}
              {rows.map(({ w, i }) => {
                const error = fields[`windows.${i}.startTime`] ?? fields[`windows.${i}.endTime`] ?? fields[`windows.${i}.slotMinutes`];
                return (
                  <div key={i} className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Input type="time" aria-label={`Entrada del ${label.toLowerCase()}`} className="w-32" value={w.startTime} onChange={(e) => change(i, { startTime: e.target.value })} />
                      <span className="text-sm text-muted-foreground">a</span>
                      <Input type="time" aria-label={`Salida del ${label.toLowerCase()}`} className="w-32" value={w.endTime} onChange={(e) => change(i, { endTime: e.target.value })} />
                      <Select aria-label={`Cada cuánto empieza una cita el ${label.toLowerCase()}`} className="w-auto" value={String(w.slotMinutes)} onChange={(e) => change(i, { slotMinutes: Number(e.target.value) })}>
                        {[...new Set([...STEPS, w.slotMinutes])].sort((a, b) => a - b).map((s) => (
                          <option key={s} value={s}>
                            Cada {s} min
                          </option>
                        ))}
                      </Select>
                      <Button type="button" size="sm" variant="ghost" onClick={() => edit(list.filter((_, j) => j !== i))}>
                        Quitar
                      </Button>
                    </div>
                    {error && <p className="text-sm text-destructive">{error}</p>}
                  </div>
                );
              })}
            </div>
          );
        })}
        {save.error && !Object.keys(fields).length && <Alert>{save.error.message}</Alert>}
        {save.error && Object.keys(fields).length > 0 && <Alert>Revisá los horarios marcados.</Alert>}
        {saved && <Alert tone="info">Listo, el horario quedó guardado.</Alert>}
        <Button
          disabled={save.isPending || windows === null}
          onClick={() =>
            save.mutate(
              { windows: list },
              {
                onSuccess: () => {
                  setWindows(null);
                  setSaved(true);
                },
              },
            )
          }
        >
          Guardar horario
        </Button>
      </CardContent>
    </Card>
  );
}

export function AvailabilityPage() {
  const options = useAgendaOptions();
  const [who, setWho] = useState<string | null>(null);
  if (options.isPending) return <p className="text-muted-foreground">Cargando…</p>;
  if (options.error) return <Alert>{options.error.message}</Alert>;
  const opts = options.data;
  const selected = who ?? opts.ownMembershipId ?? opts.professionals[0]?.membershipId ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Horario de atención"
        description="Los días y horas en que tus clientes pueden pedirte citas desde el portal. Vos siempre podés agendar fuera de este horario."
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
              {p.membershipId === opts.ownMembershipId ? `Mi horario (${p.name})` : p.name}
            </option>
          ))}
        </Select>
      )}
      {selected ? <AvailabilityEditor membershipId={selected} timezone={opts.timezone} /> : <Alert tone="info">No hay profesionales activos en el equipo.</Alert>}
    </div>
  );
}
