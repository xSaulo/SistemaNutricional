import type { MealPlan, MealPlanContent } from '@sn/shared';
import { FilterPills } from '@/components/filter-pills';
import { EmptyState } from '@/components/empty-state';
import { UtensilsCrossed, MousePointerClick } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useCan } from '@/features/auth/permissions';
import { PlanEditor } from '@/features/nutrition/plan-editor';
import { PlanView } from '@/features/nutrition/plan-view';
import { nutritionKeys, useTemplate, useTemplates } from '@/features/nutrition/queries';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { Loading } from '@/components/loading';
import { cn } from '@/lib/cn';
import { Badge } from '@/components/ui/badge';
import { confirmDialog } from '@/components/confirm-dialog';

/** Plantillas de planes alimenticios de la organización. */
export function TemplatesPage() {
  const can = useCan();
  const writable = can('nutrition.plans.write');
  const qc = useQueryClient();
  const [archived, setArchived] = useState(false);
  const list = useTemplates(archived);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const shown = useTemplate(selected);

  const refresh = (t: MealPlan) => {
    qc.setQueryData(nutritionKeys.template(t.id), t);
    return qc.invalidateQueries({ queryKey: ['meal-plan-templates'] });
  };
  const create = useMutation({
    mutationFn: (fromId: string | null) => api<MealPlan>('/meal-plan-templates', { method: 'POST', body: { fromId } }),
    onSuccess: async (t) => {
      await refresh(t);
      setArchived(false);
      setSelected(t.id);
      setEditing(true);
    },
  });
  const toggle = useMutation({
    mutationFn: ({ id, restore }: { id: string; restore: boolean }) =>
      api<MealPlan>(`/meal-plan-templates/${id}/${restore ? 'restore' : 'archive'}`, { method: 'POST' }),
    onSuccess: async (t) => {
      await refresh(t);
      setSelected(null);
    },
  });
  const error = create.error ?? toggle.error;

  if (editing && shown.data) {
    return (
      <PlanEditor
        key={shown.data.id}
        plan={shown.data}
        kind="template"
        onSave={async (content: MealPlanContent) => {
          const t = await api<MealPlan>(`/meal-plan-templates/${shown.data!.id}`, { method: 'PUT', body: content });
          await refresh(t);
          return t;
        }}
        onClose={() => setEditing(false)}
      />
    );
  }

  const t = shown.data;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Plantillas de planes"
        description="Planes base para copiar a cada cliente y ajustar."
        actions={
          writable && (
            <Button disabled={create.isPending} onClick={() => create.mutate(null)}>
              Nueva plantilla
            </Button>
          )
        }
      />
      {error && <Alert>{error.message}</Alert>}
      <div className="grid gap-6 lg:grid-cols-[19rem_1fr]">
        <section aria-label="Lista" className="overflow-hidden rounded-xl border bg-card shadow-sm lg:self-start">
          <div className="border-b p-3">
            <FilterPills
              options={[
                ['active', 'En uso'],
                ['archived', 'Archivadas'],
              ]}
              value={archived ? 'archived' : 'active'}
              onChange={(v) => {
                setArchived(v === 'archived');
                setSelected(null);
              }}
              label="Qué ver"
            />
          </div>
          {list.isPending && <Loading className="p-4" />}
          {list.error && <Alert className="m-3">{list.error.message}</Alert>}
          {list.data?.length === 0 && (
            <p className="p-4 text-sm text-muted-foreground">
              {archived ? 'No hay plantillas archivadas.' : 'Todavía no hay plantillas. Creá una o guardá el plan de un cliente como plantilla.'}
            </p>
          )}
          <ul className="divide-y lg:max-h-[calc(100dvh-16rem)] lg:overflow-y-auto">
            {list.data?.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  aria-current={selected === p.id ? 'true' : undefined}
                  onClick={() => setSelected(p.id)}
                  className={cn(
                    'flex w-full items-center gap-3 border-l-2 px-4 py-3 text-left text-sm transition-colors',
                    selected === p.id ? 'border-primary bg-secondary' : 'border-transparent hover:bg-muted/60',
                  )}
                >
                  <span
                    className={cn(
                      'grid size-9 shrink-0 place-items-center rounded-lg',
                      selected === p.id ? 'bg-card text-primary' : 'bg-muted text-muted-foreground',
                    )}
                  >
                    <UtensilsCrossed className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn('block truncate font-medium', selected === p.id && 'text-secondary-foreground')}>{p.title}</span>
                    <span className="block text-xs text-muted-foreground">Actualizada {formatDate(p.updatedAt)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <div className="min-w-0 space-y-4">
          {!selected && <EmptyState icon={MousePointerClick} title="Elegí una plantilla para verla." />}
          {selected && shown.isPending && <Loading />}
          {shown.error && <Alert>{shown.error.message}</Alert>}
          {t && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-sm sm:p-5">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wider text-primary">Plantilla</p>
                  <h2 className="truncate text-xl font-semibold tracking-tight">{t.title}</h2>
                  {t.archivedAt && <Badge className="mt-1">Archivada</Badge>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {writable && !t.archivedAt && (
                    <Button variant="outline" onClick={() => setEditing(true)}>
                      Editar
                    </Button>
                  )}
                  {writable && (
                    <Button variant="outline" disabled={create.isPending} onClick={() => create.mutate(t.id)}>
                      Duplicar
                    </Button>
                  )}
                  <Link to={`/imprimir/plantillas/${t.id}`} target="_blank" rel="noopener" className={buttonVariants({ variant: 'outline' })}>
                    Imprimir o PDF
                  </Link>
                  {writable && (
                    <Button
                      variant="ghost"
                      disabled={toggle.isPending}
                      onClick={async () => {
                        if (
                          t.archivedAt ||
                          (await confirmDialog({
                            title: `¿Archivar la plantilla «${t.title}»?`,
                            description: 'Los planes copiados de ella no cambian.',
                            confirmLabel: 'Archivar',
                          }))
                        ) {
                          toggle.mutate({ id: t.id, restore: !!t.archivedAt });
                        }
                      }}
                    >
                      {t.archivedAt ? 'Restaurar' : 'Archivar'}
                    </Button>
                  )}
                </div>
              </div>
              {t.meals.length === 0 && t.supplements.length === 0 ? (
                <Card>
                  <CardContent className="py-6 text-sm text-muted-foreground">La plantilla está vacía.</CardContent>
                </Card>
              ) : (
                <>
                  <PlanView plan={t} />
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
