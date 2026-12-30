import type { Routine, RoutineContent } from '@sn/shared';
import { FilterPills } from '@/components/filter-pills';
import { EmptyState } from '@/components/empty-state';
import { Dumbbell, MousePointerClick, Send } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useCan } from '@/features/auth/permissions';
import { useCurrentSession } from '@/features/auth/require-session';
import { trainingKeys, useRoutineTemplate, useRoutineTemplates } from '@/features/training/queries';
import { AssignSheet } from '@/features/training/assign-sheet';
import { RoutineEditor } from '@/features/training/routine-editor';
import { RoutineView } from '@/features/training/routine-view';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { Loading } from '@/components/loading';
import { cn } from '@/lib/cn';
import { Badge } from '@/components/ui/badge';
import { confirmDialog } from '@/components/confirm-dialog';

type Show = 'active' | 'mine' | 'archived';

/**
 * Plantillas de rutinas de entrenamiento de la organización. «Mías» deja solo
 * las que creó quien entra; `?editar=` abre una directo en el editor (D173).
 */
export function RoutineTemplatesPage() {
  const can = useCan();
  const session = useCurrentSession();
  const writable = can('training.routines.write');
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [show, setShow] = useState<Show>('active');
  const archived = show === 'archived';
  const list = useRoutineTemplates(archived);
  const items = show === 'mine' ? list.data?.filter((p) => p.createdBy === session.user.id) : list.data;
  const [selected, setSelected] = useState<string | null>(params.get('editar'));
  const [editing, setEditing] = useState(writable && !!params.get('editar'));
  const editParam = params.get('editar');
  useEffect(() => {
    if (!editParam) return;
    setSelected(editParam);
    if (writable) setEditing(true);
    setParams({}, { replace: true });
  }, [editParam, writable, setParams]);
  const [assigning, setAssigning] = useState(false);
  const shown = useRoutineTemplate(selected);

  const refresh = (t: Routine) => {
    qc.setQueryData(trainingKeys.template(t.id), t);
    return qc.invalidateQueries({ queryKey: ['routine-templates'] });
  };
  const create = useMutation({
    mutationFn: (fromId: string | null) => api<Routine>('/routine-templates', { method: 'POST', body: { fromId } }),
    onSuccess: async (t) => {
      await refresh(t);
      if (show === 'archived') setShow('active');
      setSelected(t.id);
      setEditing(true);
    },
  });
  const toggle = useMutation({
    mutationFn: ({ id, restore }: { id: string; restore: boolean }) =>
      api<Routine>(`/routine-templates/${id}/${restore ? 'restore' : 'archive'}`, { method: 'POST' }),
    onSuccess: async (t) => {
      await refresh(t);
      setSelected(null);
    },
  });
  const error = create.error ?? toggle.error;

  if (editing && shown.data) {
    return (
      <RoutineEditor
        key={shown.data.id}
        routine={shown.data}
        kind="template"
        onSave={async (content: RoutineContent) => {
          const t = await api<Routine>(`/routine-templates/${shown.data!.id}`, { method: 'PUT', body: content });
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
        title="Rutinas"
        description="Rutinas base para copiar a cada cliente y ajustar."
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
            <FilterPills<Show>
              options={[
                ['active', 'En uso'],
                ['mine', 'Mías'],
                ['archived', 'Archivadas'],
              ]}
              value={show}
              onChange={(v) => {
                setShow(v);
                setSelected(null);
              }}
              label="Qué ver"
            />
          </div>
          {list.isPending && <Loading className="p-4" />}
          {list.error && <Alert className="m-3">{list.error.message}</Alert>}
          {items?.length === 0 && (
            <p className="p-4 text-sm text-muted-foreground">
              {archived
                ? 'No hay plantillas archivadas.'
                : show === 'mine'
                  ? 'Todavía no creaste plantillas. Tocá «Nueva plantilla» o guardá la rutina de un cliente como plantilla.'
                  : 'Todavía no hay plantillas. Creá una o guardá la rutina de un cliente como plantilla.'}
            </p>
          )}
          <ul className="divide-y lg:max-h-[calc(100dvh-16rem)] lg:overflow-y-auto">
            {items?.map((p) => (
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
                    <Dumbbell className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn('block truncate font-medium', selected === p.id && 'text-secondary-foreground')}>{p.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {p.sessionCount === 1 ? '1 sesión' : `${p.sessionCount} sesiones`} · actualizada {formatDate(p.updatedAt)}
                      {show !== 'mine' && p.createdBy === session.user.id && ' · tuya'}
                    </span>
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
                  <p className="text-xs font-semibold uppercase tracking-wider text-primary">Rutina base</p>
                  <h2 className="truncate text-xl font-semibold tracking-tight">{t.name}</h2>
                  {t.archivedAt && <Badge className="mt-1">Archivada</Badge>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {writable && can('clients.read') && !t.archivedAt && t.sessionCount > 0 && (
                    <Button onClick={() => setAssigning(true)}>
                      <Send aria-hidden className="size-4" />
                      Asignar a clientes
                    </Button>
                  )}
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
                  {writable && (
                    <Button
                      variant="ghost"
                      disabled={toggle.isPending}
                      onClick={async () => {
                        if (
                          t.archivedAt ||
                          (await confirmDialog({
                            title: `¿Archivar la plantilla «${t.name}»?`,
                            description: 'Las rutinas copiadas de ella no cambian.',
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
              <RoutineView routine={t} />
              {assigning && <AssignSheet templateId={t.id} onClose={() => setAssigning(false)} />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
