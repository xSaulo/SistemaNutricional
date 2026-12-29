import { FOOD_ALERT_KINDS, type MealPlan, type MealPlanContent, type MealPlanSummary, PLAN_STATUS_LABELS } from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Apple, Copy, PencilLine, Plus, Printer, Send } from 'lucide-react';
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
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';
import { PlanEditor } from './plan-editor';
import { checklistMedications, PlanView, WarningsAlert } from './plan-view';
import { nutritionKeys, useMealPlan, useMealPlans, useTemplates } from './queries';
import { Loading } from '@/components/loading';
import { confirmDialog, promptDialog } from '@/components/confirm-dialog';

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

  /** Editar la versión vigente: abre el borrador que ya salió de ella o crea uno nuevo con su contenido. */
  const editVersion = (p: MealPlanSummary) => {
    setNotice(null);
    const pending = drafts.find((d) => d.basedOnPlanId === p.id);
    if (pending) {
      setSelected(pending.id);
      setEditing(pending.id);
    } else create.mutate(p.id);
  };

  if (editing && shown.data && shown.data.id === editing) {
    const base = list.find((p) => p.id === shown.data.basedOnPlanId && p.status === 'active');
    return (
      <PlanEditor
        key={editing}
        plan={shown.data}
        kind="client"
        alertCodes={alertCodes}
        referenceKcal={tdee}
        baseVersion={base?.version ?? null}
        onSave={async (content: MealPlanContent) => {
          const plan = await api<MealPlan>(`/clients/${clientId}/meal-plans/${editing}`, { method: 'PUT', body: content });
          await refresh(plan);
          return plan;
        }}
        onPublish={
          editable
            ? async () => {
                const plan = await api<MealPlan>(`/clients/${clientId}/meal-plans/${editing}/publish`, { method: 'POST' });
                await refresh(plan);
                setEditing(null);
                setSelected(plan.id);
                setNotice(`Versión ${plan.version} publicada. Es la que ve el cliente desde hoy${base ? `; la versión ${base.version} quedó en el historial` : ''}.`);
              }
            : undefined
        }
        onClose={() => setEditing(null)}
      />
    );
  }

  const plan = shown.data;
  const pendingDraft = plan?.status === 'active' ? drafts.find((d) => d.basedOnPlanId === plan.id) : undefined;
  const versions = [...drafts, ...(active ? [active] : []), ...history];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Plan alimenticio</h2>
        {editable && !creating && (
          <Button
            variant="outline"
            onClick={() => {
              setNotice(null);
              setCreating(true);
            }}
          >
            <Plus className="size-4" aria-hidden /> Nuevo plan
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
        <div className="space-y-4">
          <VersionStrip items={versions} current={shownId} onSelect={setSelected} />

          {shown.isPending && shownId && <Loading />}
          {shown.error && <Alert>{shown.error.message}</Alert>}
          {plan && (
            <div className="animate-enter space-y-4">
              <div className="rounded-2xl border bg-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-secondary text-primary" aria-hidden>
                      <Apple className="size-5" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="truncate text-lg leading-tight font-semibold">{plan.title}</h3>
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                        <Badge tone={statusTone(plan.status)}>{PLAN_STATUS_LABELS[plan.status]}</Badge>
                        <span>Versión {plan.version}</span>
                        {period(plan) && <span>{period(plan)}</span>}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {editable && plan.status === 'active' && (
                      <Button disabled={create.isPending} onClick={() => editVersion(plan)}>
                        <PencilLine className="size-4" aria-hidden /> {create.isPending ? 'Abriendo…' : 'Editar versión'}
                      </Button>
                    )}
                    {editable && plan.status === 'draft' && (
                      <>
                        <Button variant="outline" onClick={() => setEditing(plan.id)}>
                          <PencilLine className="size-4" aria-hidden /> Editar
                        </Button>
                        <Button
                          disabled={action.isPending}
                          onClick={async () => {
                            const ok = await confirmDialog({
                              title: `¿Publicar «${plan.title}»?`,
                              description: active ? `El plan vigente «${active.title}» pasa al historial.` : 'El cliente lo verá en su portal.',
                              confirmLabel: 'Publicar',
                            });
                            if (ok) action.mutate({ id: plan.id, kind: 'publish' });
                          }}
                        >
                          <Send className="size-4" aria-hidden /> Publicar
                        </Button>
                      </>
                    )}
                    {editable && plan.status === 'archived' && (
                      <Button variant="outline" disabled={create.isPending} onClick={() => create.mutate(plan.id)}>
                        <Copy className="size-4" aria-hidden /> Nueva versión desde esta
                      </Button>
                    )}
                    <Link to={printPlanPath(clientId, plan.id)} target="_blank" rel="noopener" className={buttonVariants({ variant: 'outline' })}>
                      <Printer className="size-4" aria-hidden /> Imprimir o PDF
                    </Link>
                    {can('nutrition.plans.write') && (
                      <Button
                        variant="ghost"
                        disabled={toTemplate.isPending}
                        onClick={async () => {
                          const title = await promptDialog({
                            title: 'Guardar como plantilla',
                            label: 'Nombre de la plantilla',
                            defaultValue: plan.title,
                            confirmLabel: 'Guardar plantilla',
                          });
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
                        onClick={async () => {
                          const ok = await confirmDialog(
                            plan.status === 'active'
                              ? {
                                  title: '¿Archivar el plan vigente?',
                                  description: 'El cliente se queda sin plan hasta que publiqués otro.',
                                  confirmLabel: 'Archivar',
                                  tone: 'danger',
                                }
                              : { title: '¿Descartar este borrador?', description: 'Queda en el historial.', confirmLabel: 'Descartar', tone: 'danger' },
                          );
                          if (ok) action.mutate({ id: plan.id, kind: 'archive' });
                        }}
                      >
                        {plan.status === 'active' ? 'Archivar' : 'Descartar'}
                      </Button>
                    )}
                  </div>
                </div>
                {editable && plan.status === 'active' && (
                  <p className="mt-3 text-xs text-muted-foreground">
                    {pendingDraft
                      ? `Tenés cambios sin publicar en la versión ${pendingDraft.version}. «Editar versión» los abre de nuevo.`
                      : 'Al editar se arma la versión siguiente con este contenido. El cliente sigue viendo esta hasta que publiqués los cambios, y esta queda en el historial.'}
                  </p>
                )}
              </div>
              <WarningsAlert warnings={plan.warnings} />
              {/* Una versión vieja muestra lo que tenía; la vigente y el borrador, lo de «Medicamentos y suplementos» (D156). */}
              <PlanView plan={plan} supplements={plan.status === 'archived' ? undefined : checklistMedications(medications.data)} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const STATUS_DOT: Record<MealPlanSummary['status'], string> = {
  active: 'bg-primary',
  draft: 'bg-warning-soft-foreground',
  archived: 'bg-muted-foreground/50',
};

/** Las versiones del plan en una fila: borradores, la vigente y el historial. */
function VersionStrip({ items, current, onSelect }: { items: MealPlanSummary[]; current: string | null; onSelect: (id: string) => void }) {
  return (
    <nav aria-label="Versiones del plan" className="board-scroll -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
      {items.map((p) => {
        const on = current === p.id;
        const when =
          p.status === 'active'
            ? p.validFrom
              ? `Desde ${formatDate(p.validFrom)}`
              : 'Vigente'
            : p.status === 'draft'
              ? 'Sin publicar'
              : p.validTo
                ? `Hasta ${formatDate(p.validTo)}`
                : 'Archivado';
        return (
          <button
            key={p.id}
            type="button"
            aria-current={on ? 'true' : undefined}
            onClick={() => onSelect(p.id)}
            className={cn(
              'flex shrink-0 items-center gap-2.5 rounded-2xl border px-3 py-2 text-left text-sm transition-colors',
              on ? 'border-primary bg-secondary text-secondary-foreground' : 'bg-card hover:border-primary/40',
            )}
          >
            <span className={cn('size-2.5 rounded-full', STATUS_DOT[p.status])} aria-hidden />
            <span>
              <span className="block font-semibold">
                Versión {p.version} · {PLAN_STATUS_LABELS[p.status]}
              </span>
              <span className="block text-xs text-muted-foreground">{when}</span>
            </span>
          </button>
        );
      })}
    </nav>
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
