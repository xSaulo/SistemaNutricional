import type { Routine, RoutineContent } from '@sn/shared';
import { FilterPills } from '@/components/filter-pills';
import { EmptyState } from '@/components/empty-state';
import { MousePointerClick } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useCan } from '@/features/auth/permissions';
import { trainingKeys, useRoutineTemplate, useRoutineTemplates } from '@/features/training/queries';
import { RoutineEditor } from '@/features/training/routine-editor';
import { RoutineView } from '@/features/training/routine-view';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

/** Plantillas de rutinas de entrenamiento de la organización. */
export function RoutineTemplatesPage() {
  const can = useCan();
  const writable = can('training.routines.write');
  const qc = useQueryClient();
  const [archived, setArchived] = useState(false);
  const list = useRoutineTemplates(archived);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const shown = useRoutineTemplate(selected);

  const refresh = (t: Routine) => {
    qc.setQueryData(trainingKeys.template(t.id), t);
    return qc.invalidateQueries({ queryKey: ['routine-templates'] });
  };
  const create = useMutation({
    mutationFn: (fromId: string | null) => api<Routine>('/routine-templates', { method: 'POST', body: { fromId } }),
    onSuccess: async (t) => {
      await refresh(t);
      setArchived(false);
      setSelected(t.id);
      setEditing(true);
    },
  });
  const toggle = useMutation({
    mutationFn: ({ id, restore }: { id: string; restore: boolean }) => api<Routine>(`/routine-templates/${id}/${restore ? 'restore' : 'archive'}`, { method: 'POST' }),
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
        <div className="space-y-3 rounded-3xl border bg-card p-3 shadow-sm lg:self-start">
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
          {list.isPending && <p className="text-muted-foreground">Cargando…</p>}
          {list.error && <Alert>{list.error.message}</Alert>}
          {list.data?.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {archived ? 'No hay plantillas archivadas.' : 'Todavía no hay plantillas. Creá una o guardá la rutina de un cliente como plantilla.'}
            </p>
          )}
          <ul className="space-y-1">
            {list.data?.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  aria-current={selected === p.id ? 'true' : undefined}
                  onClick={() => setSelected(p.id)}
                  className={`w-full rounded-2xl px-3 py-2.5 text-left text-sm transition-colors ${selected === p.id ? 'bg-secondary font-semibold text-secondary-foreground' : 'hover:bg-muted'}`}
                >
                  <span className="block truncate">{p.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {p.sessionCount === 1 ? '1 sesión' : `${p.sessionCount} sesiones`} · actualizada {formatDate(p.updatedAt)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="min-w-0 space-y-4">
          {!selected && <EmptyState icon={MousePointerClick} title="Elegí una plantilla para verla." />}
          {selected && shown.isPending && <p className="text-muted-foreground">Cargando…</p>}
          {shown.error && <Alert>{shown.error.message}</Alert>}
          {t && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <h2 className="font-display text-2xl font-extrabold tracking-tight">{t.name}</h2>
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
                  {writable && (
                    <Button
                      variant="ghost"
                      disabled={toggle.isPending}
                      onClick={() => {
                        if (t.archivedAt || window.confirm(`¿Archivar la plantilla «${t.name}»? Las rutinas copiadas de ella no cambian.`)) {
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
            </>
          )}
        </div>
      </div>
    </div>
  );
}
