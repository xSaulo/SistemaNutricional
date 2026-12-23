import { type Permission, PERMISSIONS, type RoleInput, roleInputSchema, type RoleSummary } from '@sn/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Check } from 'lucide-react';
import { FormField } from '@/components/form-field';
import { celebrate } from '@/components/form/celebrate';
import { FormSheet } from '@/components/form/form-sheet';
import { cn } from '@/lib/cn';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useCurrentSession } from '@/features/auth/require-session';
import { api, fieldErrorsOf } from '@/lib/api';
import { zodFieldErrors } from '@/lib/zod-errors';
import { KeyRound, Plus } from 'lucide-react';
import { Loading } from '@/components/loading';

/** Roles de la organización: los base y los propios, con sus permisos. */
export function RolesSettingsPage() {
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api<RoleSummary[]>('/roles') });
  const [editing, setEditing] = useState<RoleSummary | 'new' | null>(null);

  if (roles.isPending) return <Loading />;
  if (roles.error) return <Alert>{roles.error.message}</Alert>;

  return (
    <div className="space-y-4">
      {editing && <RoleEditor role={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />}
      <div className="flex justify-end">
        <Button onClick={() => setEditing('new')}>
          <Plus className="size-4" aria-hidden />
          Nuevo rol
        </Button>
      </div>
      <Card className="divide-y">
        {roles.data.map((r) => (
          <div key={r.id} className="flex items-center gap-4 px-5 py-4">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-secondary text-primary">
              <KeyRound className="size-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                {r.name} {r.isSystem && <Badge>Base</Badge>}
              </p>
              <p className="text-sm text-muted-foreground">
                {r.permissions.length} permisos · {r.memberCount === 1 ? '1 persona' : `${r.memberCount} personas`}
              </p>
            </div>
            {r.key !== 'owner' && (
              <Button size="sm" variant="outline" onClick={() => setEditing(r)}>
                Editar
              </Button>
            )}
          </div>
        ))}
      </Card>
    </div>
  );
}

function RoleEditor({ role, onDone }: { role: RoleSummary | null; onDone: () => void }) {
  const qc = useQueryClient();
  const session = useCurrentSession();
  const mine = new Set(session.permissions);
  const [name, setName] = useState(role?.name ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const [perms, setPerms] = useState<Set<Permission>>(new Set(role?.permissions ?? []));
  const [errors, setErrors] = useState<Record<string, string>>({});

  const done = () => {
    qc.invalidateQueries({ queryKey: ['roles'] });
    onDone();
  };
  const save = useMutation({
    mutationFn: (input: RoleInput) => (role ? api<RoleSummary>(`/roles/${role.id}`, { method: 'PUT', body: input }) : api<RoleSummary>('/roles', { method: 'POST', body: input })),
    onSuccess: (r) => {
      celebrate({ title: role ? 'Rol guardado' : 'Rol creado', description: r.name });
      done();
    },
    onError: (err) => setErrors(fieldErrorsOf(err)),
  });
  const remove = useMutation({ mutationFn: () => api<void>(`/roles/${role!.id}`, { method: 'DELETE' }), onSuccess: done });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = roleInputSchema.safeParse({ name, description, permissions: [...perms] });
    if (!parsed.success) return setErrors(zodFieldErrors(parsed.error));
    setErrors({});
    save.mutate(parsed.data);
  }

  const error = save.error ?? remove.error;
  return (
    <FormSheet
      onClose={onDone}
      onSubmit={submit}
      icon={KeyRound}
      eyebrow="Roles y permisos"
      title={role ? `Editar rol: ${role.name}` : 'Nuevo rol'}
      description="Solo podés dar permisos que vos mismo tenés."
      pending={save.isPending}
      error={error && !Object.keys(fieldErrorsOf(error)).length ? error.message : null}
      wide
      extraActions={
        role && !role.isSystem ? (
          <Button
            type="button"
            variant="ghost"
            className="text-destructive"
            disabled={remove.isPending || role.memberCount > 0}
            title={role.memberCount > 0 ? 'Primero cambiá de rol a quienes lo tienen.' : undefined}
            onClick={() => remove.mutate()}
          >
            Eliminar rol
          </Button>
        ) : undefined
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="role-name" label="Nombre" error={errors.name}>
          <Input id="role-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField id="role-description" label="Descripción (opcional)" error={errors.description}>
          <Input id="role-description" value={description} onChange={(e) => setDescription(e.target.value)} />
        </FormField>
      </div>
      <fieldset className="space-y-2">
        <legend className="flex w-full items-center justify-between text-sm font-medium">
          Permisos
          <span key={perms.size} className="animate-pop rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-primary">
            {perms.size} de {Object.keys(PERMISSIONS).length}
          </span>
        </legend>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {(Object.entries(PERMISSIONS) as Array<[Permission, string]>).map(([key, label]) => {
            const allowed = mine.has(key) || perms.has(key);
            const on = perms.has(key);
            return (
              <label
                key={key}
                className={cn(
                  'flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 text-sm transition-colors',
                  on ? 'border-primary/40 bg-secondary/60' : 'bg-card hover:bg-muted/40',
                  !allowed && 'cursor-not-allowed opacity-50',
                )}
              >
                <input
                  type="checkbox"
                  className="peer sr-only"
                  disabled={!allowed}
                  checked={on}
                  onChange={(e) => {
                    const next = new Set(perms);
                    if (e.target.checked) next.add(key);
                    else next.delete(key);
                    setPerms(next);
                  }}
                />
                <span
                  aria-hidden
                  className={cn(
                    'mt-0.5 grid size-4 shrink-0 place-items-center rounded border transition-colors peer-focus-visible:ring-4 peer-focus-visible:ring-primary/20',
                    on ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card',
                  )}
                >
                  {on && <Check className="animate-check size-3" strokeWidth={3} />}
                </span>
                {label}
              </label>
            );
          })}
        </div>
      </fieldset>
    </FormSheet>
  );
}
