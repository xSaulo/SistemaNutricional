import type { PortalMealPlan, Routine } from '@sn/shared';
import { useQuery } from '@tanstack/react-query';
import { Dumbbell, Leaf } from 'lucide-react';
import { useEffect } from 'react';
import { Loading } from '@/components/loading';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useCurrentSession } from '@/features/auth/require-session';
import { OrganizationLogo, useOrganization } from '@/features/organization/organization';
import { SessionExercises, sessionDays } from '@/features/training/routine-view';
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

/** Hoja A4 vertical; el margen lo ponen la cabeza y el pie de la tabla, que se repiten en cada hoja. */
const ROUTINE_PAGE_CSS = '@page { size: A4 portrait; margin: 0; }';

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

  return (
    <div className="min-h-screen bg-muted/50 py-6 print:min-h-0 print:bg-transparent print:py-0">
      <style>{ROUTINE_PAGE_CSS}</style>
      <div className="mx-auto mb-4 flex max-w-[210mm] flex-wrap items-center justify-between gap-2 px-4 print:hidden">
        <p className="text-sm text-muted-foreground">Para guardarlo como PDF, elegí «Guardar como PDF» en el destino.</p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => window.close()}>
            Cerrar
          </Button>
          <Button onClick={() => window.print()}>Imprimir o guardar PDF</Button>
        </div>
      </div>
      <div className="mx-auto max-w-[210mm] bg-card shadow-sm print:max-w-none print:shadow-none">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <td className="h-[10mm] p-0" />
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="space-y-4 px-[12mm] py-0 align-top">
                <header className="flex items-center gap-4 rounded-2xl border-2 border-primary/25 px-4 py-3">
                  <OrganizationLogo className="size-12 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold tracking-wide text-primary uppercase">{orgName}</p>
                    <h1 className="text-xl leading-tight font-bold">{routine.name}</h1>
                    <p className="text-sm font-medium">{name}</p>
                  </div>
                  <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 text-right text-xs">
                    <dt className="text-muted-foreground">Versión</dt>
                    <dd className="font-semibold">{routine.version}</dd>
                    {routine.validFrom && (
                      <>
                        <dt className="text-muted-foreground">Vigente desde</dt>
                        <dd className="font-semibold">{formatDate(routine.validFrom)}</dd>
                      </>
                    )}
                    <dt className="text-muted-foreground">Impreso</dt>
                    <dd>{formatDate(new Date().toISOString())}</dd>
                  </dl>
                </header>
                {(routine.goal || routine.notes) && (
                  <section className="space-y-1 rounded-2xl bg-muted/60 px-4 py-3 text-sm print:border print:bg-transparent">
                    {routine.goal && (
                      <p>
                        <span className="text-muted-foreground">Objetivo: </span>
                        {routine.goal}
                      </p>
                    )}
                    {routine.notes && <p className="whitespace-pre-line">{routine.notes}</p>}
                  </section>
                )}
                {routine.sessions.map((s) => (
                  <section key={s.id} className="break-inside-avoid rounded-2xl border px-4 py-3">
                    <h2 className="flex items-center gap-2 text-base font-bold">
                      <Dumbbell aria-hidden className="size-4 text-primary" /> {s.name}
                    </h2>
                    <p className="text-xs text-muted-foreground">{[sessionDays(s.daysOfWeek), s.scheduledTime, s.focus].filter(Boolean).join(' · ')}</p>
                    {s.notes && <p className="mt-1 text-sm whitespace-pre-line">{s.notes}</p>}
                    <SessionExercises session={s} />
                  </section>
                ))}
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td className="h-[11mm] px-[12mm] align-bottom">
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
