import { FOOD_ALERT_KINDS, type MealPlan, type MealPlanContent, type MealPlanSummary, PLAN_STATUS_LABELS } from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { useCan } from '@/features/auth/permissions';
import { useLatestMeasurements } from '@/features/measurements/queries';
import { useConditions, useMedications } from '@/features/records/queries';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { PlanEditor } from './plan-editor';
import { checklistMedications, PlanTargets, PlanView, WarningsAlert } from './plan-view';
import { nutritionKeys, useMealPlan, useMealPlans, useTemplates } from './queries';
import { Loading } from '@/components/loading';

const statusTone = (s: MealPlanSummary['status']) => (s === 'active' ? 'primary' : s === 'draft' ? 'accent' : 'neutral');

function period(p: Pick<MealPlanSummary, 'validFrom' | 'validTo'>): string {
  if (p.validFrom && p.validTo) return `Del ${formatDate(p.validFrom)} al ${formatDate(p.validTo)}`;
  if (p.validFrom) return `Desde el ${formatDate(p.validFrom)}`;
  if (p.validTo) return `Hasta el ${formatDate(p.validTo)}`;
  return '';
}

export const printPlanPath = (clientId: string, planId: string) => `/imprimir/clientes/${clientId}/planes/${planId}`;

/** Plan alimenticio del cliente: el vigente, los borradores y el historial. */
export function MealPlansSection({ clientId, editable }: { clientId: string; editable: boolean }) {
  const can = useCan();
  const qc = useQueryClient();
  const plans = useMealPlans(clientId);
  const conditions = useConditions(clientId, can('records.read'));
  const medications = useMedications(clientId, can('records.read'));
  const latest = useLatestMeasurements(clientId);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const list = plans.data ?? [];
  const active = list.find((p) => p.status === 'active') ?? null;
  const drafts = list.filter((p) => p.status === 'draft');
  const history = list.filter((p) => p.status === 'archived');
  const shownId = editing ?? selected ?? active?.id ?? drafts[0]?.id ?? null;
  const shown = useMealPlan(clientId, shownId);

  const alertCodes = useMemo(
    () => (conditions.data ?? []).filter((c) => c.isActive && FOOD_ALERT_KINDS.includes(c.kind) && c.code).map((c) => c.code!),
    [conditions.data],
  );
  const tdee = (latest.data ?? []).find((v) => v.code === 'tdee')?.value ?? null;

  const refresh = (plan?: MealPlan) => {
    if (plan) qc.setQueryData(nutritionKeys.plan(clientId, plan.id), plan);
    return qc.invalidateQueries({ queryKey: nutritionKeys.plans(clientId) });
  };

  const create = useMutation({
    mutationFn: (fromId: string | null) => api<MealPlan>(`/clients/${clientId}/meal-plans`, { method: 'POST', body: { fromId } }),
    onSuccess: async (plan) => {
      await refresh(plan);
      setCreating(false);
      setSelected(plan.id);
      setEditing(plan.id);
    },
  });
  const action = useMutation({
    mutationFn: ({ id, kind }: { id: string; kind: 'publish' | 'archive' }) =>
      api<MealPlan>(`/clients/${clientId}/meal-plans/${id}/${kind}`, { method: 'POST' }),
    onSuccess: async (plan, { kind }) => {
      await refresh(plan);
      setSelected(plan.id);
      setNotice(kind === 'publish' ? 'Plan publicado. Es el que ve el cliente desde hoy.' : 'Plan archivado.');
    },
  });
  const toTemplate = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      api<MealPlan>(`/clients/${clientId}/meal-plans/${id}/save-as-template`, { method: 'POST', body: { title } }),
    onSuccess: (t) => {
      qc.invalidateQueries({ queryKey: ['meal-plan-templates'] });
      setNotice(`Se guardó la plantilla «${t.title}».`);
    },
  });
  const error = create.error ?? action.error ?? toTemplate.error;

  if (editing && shown.data && shown.data.id === editing) {
    return (
      <PlanEditor
        key={editing}
        plan={shown.data}
        kind="client"
        alertCodes={alertCodes}
        referenceKcal={tdee}
        onSave={async (content: MealPlanContent) => {
          const plan = await api<MealPlan>(`/clients/${clientId}/meal-plans/${editing}`, { method: 'PUT', body: content });
          await refresh(plan);
          return plan;
        }}
        onClose={() => setEditing(null)}
      />
    );
  }

  const plan = shown.data;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Plan alimenticio</h2>
        {editable && !creating && (
          <Button
            onClick={() => {
              setNotice(null);
              setCreating(true);
            }}
          >
            Nuevo plan
          </Button>
        )}
      </div>
      {notice && <Alert tone="info">{notice}</Alert>}
      {error && <Alert>{error.message}</Alert>}
      {creating && <NewPlanCard plans={list} pending={create.isPending} onCreate={(fromId) => create.mutate(fromId)} onCancel={() => setCreating(false)} />}

      {plans.isPending && <Loading />}
      {plans.error && <Alert>{plans.error.message}</Alert>}
      {plans.data && list.length === 0 && !creating && (
        <p className="text-muted-foreground">
          {editable ? 'Todavía no tiene plan. Creá uno vacío o a partir de una plantilla.' : 'Todavía no tiene plan alimenticio.'}
        </p>
      )}

      {list.length > 0 && (
        <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
          <nav aria-label="Planes del cliente" className="space-y-4">
            <PlanList title="Vigente" items={active ? [active] : []} current={shownId} onSelect={setSelected} empty="Ninguno publicado." />
            {drafts.length > 0 && <PlanList title="Borradores" items={drafts} current={shownId} onSelect={setSelected} />}
            {history.length > 0 && <PlanList title="Historial" items={history} current={shownId} onSelect={setSelected} />}
          </nav>

          <div className="min-w-0 space-y-4">
            {shown.isPending && shownId && <p className="text-muted-foreground">Cargando el plan…</p>}
            {shown.error && <Alert>{shown.error.message}</Alert>}
            {plan && (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold">
                      {plan.title} <span className="text-sm font-normal text-muted-foreground">· versión {plan.version}</span>
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      <Badge tone={statusTone(plan.status)} className="mr-2">
                        {PLAN_STATUS_LABELS[plan.status]}
                      </Badge>
                      {period(plan)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {editable && plan.status === 'draft' && (
                      <>
                        <Button variant="outline" onClick={() => setEditing(plan.id)}>
                          Editar
                        </Button>
                        <Button
                          disabled={action.isPending}
                          onClick={() => {
                            const msg = active
                              ? `¿Publicar «${plan.title}»? El plan vigente «${active.title}» pasa al historial.`
                              : `¿Publicar «${plan.title}»? El cliente lo verá en su portal.`;
                            if (window.confirm(msg)) action.mutate({ id: plan.id, kind: 'publish' });
                          }}
                        >
                          Publicar
                        </Button>
                      </>
                    )}
                    {editable && plan.status !== 'draft' && (
                      <Button variant="outline" disabled={create.isPending} onClick={() => create.mutate(plan.id)}>
                        Nueva versión
                      </Button>
                    )}
                    <Link to={printPlanPath(clientId, plan.id)} target="_blank" rel="noopener" className={buttonVariants({ variant: 'outline' })}>
                      Imprimir o PDF
                    </Link>
                    {can('nutrition.plans.write') && (
                      <Button
                        variant="ghost"
                        disabled={toTemplate.isPending}
                        onClick={() => {
                          const title = window.prompt('Nombre de la plantilla', plan.title)?.trim();
                          if (title) toTemplate.mutate({ id: plan.id, title });
                        }}
                      >
                        Guardar como plantilla
                      </Button>
                    )}
                    {editable && plan.status !== 'archived' && (
                      <Button
                        variant="ghost"
                        disabled={action.isPending}
                        onClick={() => {
                          const msg =
                            plan.status === 'active'
                              ? '¿Archivar el plan vigente? El cliente se queda sin plan hasta que publiqués otro.'
                              : '¿Descartar este borrador? Queda en el historial.';
                          if (window.confirm(msg)) action.mutate({ id: plan.id, kind: 'archive' });
                        }}
                      >
                        {plan.status === 'active' ? 'Archivar' : 'Descartar'}
                      </Button>
                    )}
                  </div>
                </div>
                <WarningsAlert warnings={plan.warnings} />
                <PlanTargets plan={plan} />
                {/* Una versión vieja muestra lo que tenía; la vigente y el borrador, lo de «Medicamentos y suplementos». */}
                <PlanView plan={plan} supplements={plan.status === 'archived' ? undefined : checklistMedications(medications.data)} />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function PlanList({
  title,
  items,
  current,
  onSelect,
  empty,
}: {
  title: string;
  items: MealPlanSummary[];
  current: string | null;
  onSelect: (id: string) => void;
  empty?: string;
}) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</p>
      {items.length === 0 && empty && <p className="text-sm text-muted-foreground">{empty}</p>}
      <ul className="space-y-1">
        {items.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              aria-current={current === p.id ? 'true' : undefined}
              onClick={() => onSelect(p.id)}
              className={`w-full rounded-2xl px-3 py-2.5 text-left text-sm transition-colors ${current === p.id ? 'bg-secondary font-semibold text-secondary-foreground' : 'hover:bg-muted'}`}
            >
              <span className="block truncate">{p.title}</span>
              <span className="block text-xs text-muted-foreground">
                Versión {p.version}
                {p.status === 'archived' && p.validTo ? ` · hasta ${formatDate(p.validTo)}` : ''}
                {p.status === 'draft' ? ` · creado ${formatDate(p.createdAt)}` : ''}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function NewPlanCard({
  plans,
  pending,
  onCreate,
  onCancel,
}: {
  plans: MealPlanSummary[];
  pending: boolean;
  onCreate: (fromId: string | null) => void;
  onCancel: () => void;
}) {
  const templates = useTemplates();
  const [from, setFrom] = useState('');
  return (
    <Card>
      <CardHeader>
        <CardTitle>Nuevo plan</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">Se crea como borrador. El cliente no lo ve hasta que lo publiqués.</p>
        <Select aria-label="Punto de partida" value={from} onChange={(e) => setFrom(e.target.value)}>
          <option value="">Plan vacío</option>
          {(templates.data ?? []).length > 0 && (
            <optgroup label="Plantillas">
              {templates.data!.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </optgroup>
          )}
          {plans.length > 0 && (
            <optgroup label="Copiar un plan anterior">
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} · versión {p.version}
                </option>
              ))}
            </optgroup>
          )}
        </Select>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onCancel}>
            Cancelar
          </Button>
          <Button disabled={pending} onClick={() => onCreate(from || null)}>
            {pending ? 'Creando…' : 'Crear borrador'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
