import { type MealPlan, PLAN_TYPES } from '@sn/shared';
import { Leaf } from 'lucide-react';
import { useEffect } from 'react';
import { useParams } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useCan } from '@/features/auth/permissions';
import { useClient } from '@/features/clients/queries';
import { useMedications } from '@/features/records/queries';
import { checklistMedications, PlanView } from '@/features/nutrition/plan-view';
import { useMealPlan, useTemplate } from '@/features/nutrition/queries';
import { OrganizationLogo, useOrganization } from '@/features/organization/organization';
import { formatDate } from '@/lib/format';
import { Loading } from '@/components/loading';

/** Hoja A4 horizontal sin los encabezados del navegador; el margen lo ponen la cabeza y el pie de la tabla, que se repiten en cada hoja. */
const PAGE_CSS = '@page { size: A4 landscape; margin: 0; }';

/**
 * Hoja del plan para imprimir o guardar como PDF desde el navegador, en hoja
 * horizontal con los tiempos de comida lado a lado. Va fuera del marco del
 * panel para que la hoja salga limpia.
 */
export function PrintSheet({
  plan,
  clientName,
  error,
  pending,
  supplements,
}: {
  plan: MealPlan | undefined;
  clientName: string | null;
  error: Error | null;
  pending: boolean;
  supplements?: ReturnType<typeof checklistMedications>;
}) {
  const org = useOrganization();
  const orgName = org.branding.displayName ?? org.name;
  useEffect(() => {
    if (plan) document.title = `${plan.title}${clientName ? ` · ${clientName}` : ''}`;
  }, [plan, clientName]);
  if (pending) return <Loading className="p-8" />;
  if (error || !plan) return <Alert className="m-8">{error?.message ?? 'No encontramos el plan.'}</Alert>;
  const today = new Date().toISOString();
  return (
    <div className="min-h-screen bg-muted/50 py-6 print:min-h-0 print:bg-transparent print:py-0">
      <style>{PAGE_CSS}</style>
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
                <header className="flex items-center gap-4 rounded-2xl border-2 border-primary/25 px-4 py-3">
                  <OrganizationLogo className="size-12 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold tracking-wide text-primary uppercase">{orgName}</p>
                    <h1 className="text-xl leading-tight font-bold">{plan.title}</h1>
                    <p className="text-sm">
                      {clientName && <span className="font-medium">{clientName}</span>}
                      <span className="text-muted-foreground">
                        {clientName ? ' · ' : ''}
                        {PLAN_TYPES[plan.planType]}
                      </span>
                    </p>
                  </div>
                  <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 text-right text-xs">
                    <dt className="text-muted-foreground">{plan.isTemplate ? 'Tipo' : 'Versión'}</dt>
                    <dd className="font-semibold">{plan.isTemplate ? 'Plantilla' : plan.version}</dd>
                    {!plan.isTemplate && (
                      <>
                        <dt className="text-muted-foreground">Vigente desde</dt>
                        <dd className="font-semibold">{formatDate(plan.validFrom ?? plan.publishedAt ?? plan.updatedAt)}</dd>
                      </>
                    )}
                    {plan.validTo && (
                      <>
                        <dt className="text-muted-foreground">Hasta</dt>
                        <dd className="font-semibold">{formatDate(plan.validTo)}</dd>
                      </>
                    )}
                    <dt className="text-muted-foreground">Impreso</dt>
                    <dd>{formatDate(today)}</dd>
                  </dl>
                </header>
                <PlanView plan={plan} print supplements={plan.isTemplate || plan.status === 'archived' ? undefined : supplements} />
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
                    {plan.title}
                    {clientName ? ` · ${clientName}` : ''}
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

export function PrintClientPlanPage() {
  const { clientId = '', planId = '' } = useParams();
  const client = useClient(clientId);
  const plan = useMealPlan(clientId, planId);
  const can = useCan();
  const medications = useMedications(clientId, can('records.read'));
  const name = client.data ? `${client.data.firstName} ${client.data.lastName}` : null;
  return (
    <PrintSheet
      plan={plan.data}
      clientName={name}
      error={plan.error ?? client.error}
      pending={plan.isPending || client.isPending || medications.isLoading}
      supplements={checklistMedications(medications.data)}
    />
  );
}

export function PrintTemplatePage() {
  const { id = '' } = useParams();
  const plan = useTemplate(id);
  return <PrintSheet plan={plan.data} clientName={null} error={plan.error} pending={plan.isPending} />;
}
