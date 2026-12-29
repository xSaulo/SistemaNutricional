import type { PortalMealPlan, Routine, RoutineExercise, RoutineSession } from '@sn/shared';
import { useQuery } from '@tanstack/react-query';
import { Leaf, Trophy } from 'lucide-react';
import { useEffect } from 'react';
import { Loading } from '@/components/loading';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useCurrentSession } from '@/features/auth/require-session';
import { OrganizationLogo, useOrganization } from '@/features/organization/organization';
import { sessionDays } from '@/features/training/routine-view';
import { sessionGroup, TrainingIcon, weeklyTarget } from '@/features/training/week-view';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { PrintSheet } from './nutrition/print-plan';

/**
 * PDF del portal (D163): el cliente baja su plan alimenticio vigente (la misma
 * hoja horizontal que imprime el equipo, D155) y su rutina vigente. Se guarda
 * como PDF desde el cuadro de imprimir del navegador.
 */

export function PortalPrintPlanPage() {
  const session = useCurrentSession();
  const q = useQuery({ queryKey: ['portal', 'meal-plan'], queryFn: () => api<PortalMealPlan>('/portal/meal-plan') });
  const name = `${session.user.firstName} ${session.user.lastName}`.trim();
  if (q.data && !q.data.plan) return <Alert className="m-8">Todavía no tenés un plan alimenticio vigente.</Alert>;
  return <PrintSheet plan={q.data?.plan ?? undefined} clientName={name} error={q.error} pending={q.isPending} supplements={q.data?.supplements} />;
}

/** Hoja A4 horizontal, como la del plan (D155); el margen lo ponen la cabeza y el pie de la tabla, que se repiten en cada hoja. */
const ROUTINE_PAGE_CSS = '@page { size: A4 landscape; margin: 0; } @media print { * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }';

type Column = { key: string; label: string; value: (e: RoutineExercise) => string | null };

const COLUMNS: Column[] = [
  { key: 'sets', label: 'Series', value: (e) => (e.sets != null ? String(e.sets) : null) },
  { key: 'reps', label: 'Reps', value: (e) => e.reps },
  { key: 'load', label: 'Carga', value: (e) => e.load },
  { key: 'rest', label: 'Descanso', value: (e) => (e.restSeconds == null ? null : e.restSeconds >= 60 && e.restSeconds % 60 === 0 ? `${e.restSeconds / 60} min` : `${e.restSeconds} s`) },
  { key: 'tempo', label: 'Tempo', value: (e) => e.tempo },
  { key: 'effort', label: 'Esfuerzo', value: (e) => (e.effort && /^\d+([.,]\d+)?$/.test(e.effort.trim()) ? `RPE ${e.effort.trim()}` : e.effort) },
  { key: 'duration', label: 'Tiempo', value: (e) => e.duration },
  { key: 'distance', label: 'Distancia', value: (e) => e.distance },
];

/** Una sesión de la rutina para la hoja: solo las columnas que tienen algún valor (D162). */
function PrintSession({ session }: { session: RoutineSession }) {
  const cols = COLUMNS.filter((c) => session.exercises.some((e) => c.value(e)));
  const group = sessionGroup(session);
  return (
    <section className="break-inside-avoid overflow-hidden rounded-2xl border">
      <header className="flex items-center gap-3 bg-secondary/60 px-4 py-2">
        <TrainingIcon text={`${group} ${session.name}`} className="size-9" />
        <div className="min-w-0 flex-1">
          <h2 className="text-base leading-tight font-bold">{session.name}</h2>
          <p className="text-xs text-muted-foreground">
            {[group !== session.name ? group : null, `${session.exercises.length} ${session.exercises.length === 1 ? 'ejercicio' : 'ejercicios'}`].filter(Boolean).join(' · ')}
          </p>
        </div>
        {session.daysOfWeek !== 0 && (
          <span className="rounded-full bg-card px-2.5 py-1 text-[11px] font-semibold text-primary ring-1 ring-primary/20">
            Sugerida: {sessionDays(session.daysOfWeek).toLowerCase()}
            {session.scheduledTime && ` · ${session.scheduledTime}`}
          </span>
        )}
      </header>
      {session.notes && <p className="px-4 pt-2 text-xs whitespace-pre-line">{session.notes}</p>}
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="text-left text-[10px] tracking-wide text-muted-foreground uppercase">
            <th className="w-8 py-1 pl-4 font-semibold">#</th>
            <th className="py-1 font-semibold">Ejercicio</th>
            {cols.map((c) => (
              <th key={c.key} className="px-2 py-1 text-center font-semibold whitespace-nowrap">
                {c.label}
              </th>
            ))}
            <th className="py-1 pr-4 pl-2 font-semibold">Indicaciones</th>
          </tr>
        </thead>
        <tbody>
          {session.exercises.map((e, i) => (
            <tr key={e.id} className="border-t align-middle">
              <td className="py-1 pl-4 font-bold text-muted-foreground">{e.blockLabel ?? i + 1}</td>
              <td className="py-1">
                <div className="flex items-center gap-2">
                  <TrainingIcon text={`${e.primaryMuscle ?? ''} ${e.exerciseName}`} className="size-6 rounded-md" />
                  <div className="min-w-0">
                    <p className="leading-tight font-semibold">{e.exerciseName}</p>
                    {e.primaryMuscle && <p className="text-[10px] text-muted-foreground">{e.primaryMuscle}</p>}
                  </div>
                </div>
              </td>
              {cols.map((c) => (
                <td key={c.key} className="px-2 py-1 text-center font-semibold tabular-nums">
                  {c.value(e) ?? '—'}
                </td>
              ))}
              <td className="max-w-[70mm] py-1 pr-4 pl-2 whitespace-pre-line text-muted-foreground">{e.notes ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function PortalPrintRoutinePage() {
  const session = useCurrentSession();
  const org = useOrganization();
  const orgName = org.branding.displayName ?? org.name;
  const q = useQuery({ queryKey: ['portal', 'routine'], queryFn: () => api<{ routine: Routine | null }>('/portal/training/routine') });
  const routine = q.data?.routine;
  const name = `${session.user.firstName} ${session.user.lastName}`.trim();
  useEffect(() => {
    if (routine) document.title = `${routine.name} · ${name}`;
  }, [routine, name]);

  if (q.isPending) return <Loading className="p-8" />;
  if (q.error) return <Alert className="m-8">{q.error.message}</Alert>;
  if (!routine) return <Alert className="m-8">Todavía no tenés una rutina de entrenamiento vigente.</Alert>;
  const exercises = routine.sessions.reduce((n, s) => n + s.exercises.length, 0);
  const target = weeklyTarget(routine);
  const mask = routine.sessions.reduce((m, s) => m | s.daysOfWeek, 0);

  return (
    <div className="min-h-screen bg-muted/50 py-6 print:min-h-0 print:bg-transparent print:py-0">
      <style>{ROUTINE_PAGE_CSS}</style>
      <div className="mx-auto mb-4 flex max-w-[297mm] flex-wrap items-center justify-between gap-2 px-4 print:hidden">
        <p className="text-sm text-muted-foreground">Sale en hoja horizontal. Para guardarlo como PDF, elegí «Guardar como PDF» en el destino.</p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => window.close()}>
            Cerrar
          </Button>
          <Button onClick={() => window.print()}>Imprimir o guardar PDF</Button>
        </div>
      </div>
      <div className="mx-auto max-w-[297mm] bg-card shadow-sm print:max-w-none print:shadow-none">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <td className="h-[9mm] p-0" />
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="space-y-3 px-[11mm] py-0 align-top">
                <header className="flex items-center gap-4 rounded-2xl bg-gradient-to-br from-primary to-primary-hover px-5 py-4 text-primary-foreground">
                  <OrganizationLogo className="size-12 shrink-0 rounded-xl bg-card" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold tracking-wide uppercase opacity-80">{orgName} · Rutina de entrenamiento</p>
                    <h1 className="text-xl leading-tight font-extrabold">{routine.name}</h1>
                    <p className="text-sm font-medium opacity-90">{name}</p>
                    {routine.goal && (
                      <p className="mt-1 flex items-center gap-1.5 text-sm">
                        <Trophy aria-hidden className="size-4 shrink-0" /> {routine.goal}
                      </p>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <Stat value={String(target)} label={mask ? 'días por semana' : 'sesiones por semana'} />
                    <Stat value={String(routine.sessions.length)} label={routine.sessions.length === 1 ? 'sesión' : 'sesiones'} />
                    <Stat value={String(exercises)} label="ejercicios" />
                  </div>
                  <dl className="grid grid-cols-[auto_auto] gap-x-2 gap-y-0.5 text-right text-[11px]">
                    <dt className="opacity-80">Versión</dt>
                    <dd className="font-semibold">{routine.version}</dd>
                    {routine.validFrom && (
                      <>
                        <dt className="opacity-80">Vigente desde</dt>
                        <dd className="font-semibold">{formatDate(routine.validFrom)}</dd>
                      </>
                    )}
                    <dt className="opacity-80">Impreso</dt>
                    <dd>{formatDate(new Date().toISOString())}</dd>
                  </dl>
                </header>
                {routine.notes && <p className="rounded-2xl bg-muted/60 px-4 py-2.5 text-sm whitespace-pre-line">{routine.notes}</p>}
                {routine.sessions.map((s) => (
                  <PrintSession key={s.id} session={s} />
                ))}
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td className="h-[11mm] px-[11mm] align-bottom">
                <p className="flex items-center justify-between border-t pt-1 pb-[4mm] text-[10px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <Leaf className="size-3 text-primary" aria-hidden /> {orgName}
                  </span>
                  <span>
                    {routine.name} · {name}
                  </span>
                </p>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="min-w-[22mm] rounded-xl bg-primary-foreground/15 px-2 py-1.5">
      <p className="text-lg leading-none font-extrabold tabular-nums">{value}</p>
      <p className="mt-0.5 text-[10px] leading-tight opacity-85">{label}</p>
    </div>
  );
}
