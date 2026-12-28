import type { MealPlan } from '@sn/shared';
import { useEffect } from 'react';
import { useParams } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useCan } from '@/features/auth/permissions';
import { useClient } from '@/features/clients/queries';
import { useMedications } from '@/features/records/queries';
import { checklistMedications, PlanTargets, PlanView } from '@/features/nutrition/plan-view';
import { useMealPlan, useTemplate } from '@/features/nutrition/queries';
import { OrganizationLogo, useOrganization } from '@/features/organization/organization';
import { formatDate } from '@/lib/format';
import { Loading } from '@/components/loading';

/**
 * Hoja del plan para imprimir o guardar como PDF desde el navegador.
 * Va fuera del marco del panel para que la hoja salga limpia.
 */
function PrintSheet({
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
  useEffect(() => {
    if (plan) document.title = `${plan.title}${clientName ? ` · ${clientName}` : ''}`;
  }, [plan, clientName]);
  if (pending) return <Loading className="p-8" />;
  if (error || !plan) return <Alert className="m-8">{error?.message ?? 'No encontramos el plan.'}</Alert>;
  return (
    <div className="mx-auto max-w-3xl space-y-5 p-6 print:max-w-none print:p-0">
      <div className="flex justify-end gap-2 print:hidden">
        <Button variant="outline" onClick={() => window.close()}>
          Cerrar
        </Button>
        <Button onClick={() => window.print()}>Imprimir o guardar PDF</Button>
      </div>
      <p className="text-sm text-muted-foreground print:hidden">Para guardarlo como PDF, elegí «Guardar como PDF» en el destino de la impresión.</p>
      <header className="flex items-center gap-4 border-b pb-4">
        <OrganizationLogo className="size-14" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{org.branding.displayName ?? org.name}</p>
          <h1 className="text-xl font-bold">{plan.title}</h1>
          {clientName && <p>{clientName}</p>}
        </div>
        <p className="text-right text-xs text-muted-foreground">
          {plan.isTemplate ? 'Plantilla' : `Versión ${plan.version}`}
          <br />
          {formatDate(plan.publishedAt ?? plan.updatedAt)}
        </p>
      </header>
      <PlanTargets plan={plan} />
      <PlanView plan={plan} supplements={plan.isTemplate || plan.status === 'archived' ? undefined : supplements} />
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
