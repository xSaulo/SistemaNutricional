import { type InviteMemberInput, inviteMemberSchema, type MemberStatus, type MemberSummary, type RoleSummary, type Specialty } from '@sn/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Crown, Dumbbell, Headset, type LucideIcon, Salad, UserPlus, UserRound } from 'lucide-react';
import { FormField } from '@/components/form-field';
import { celebrate } from '@/components/form/celebrate';
import { ChoiceTiles } from '@/components/form/choices';
import { FormSheet } from '@/components/form/form-sheet';
import { filledShare } from '@/components/form/progress';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Initials } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Loading } from '@/components/loading';
import { DataPanel, PanelColumns, PanelFooter } from '@/components/data-panel';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useCan } from '@/features/auth/permissions';
import { useCurrentSession } from '@/features/auth/require-session';
import { memberName } from '@/features/clients/queries';
import { api, fieldErrorsOf } from '@/lib/api';
import { cn } from '@/lib/cn';
import { zodFieldErrors } from '@/lib/zod-errors';
import { confirmDialog } from '@/components/confirm-dialog';

const STATUS_LABEL: Record<MemberStatus, string> = { invited: 'Invitación enviada', active: 'Activo', disabled: 'Desactivado' };

/** Equipo de la organización: quién está, con qué rol, e invitaciones. */
export function TeamPage() {
  const can = useCan();
  const session = useCurrentSession();
  const qc = useQueryClient();
  const [inviting, setInviting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const members = useQuery({ queryKey: ['members'], queryFn: () => api<MemberSummary[]>('/members') });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api<RoleSummary[]>('/roles') });
  const manage = can('members.manage');

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['members'] });
    qc.invalidateQueries({ queryKey: ['roles'] });
  };
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; roleId?: string; status?: 'active' | 'disabled' }) =>
      api<MemberSummary>(`/members/${id}`, { method: 'PATCH', body }),
    onSuccess: refresh,
  });
  const resend = useMutation({
    mutationFn: (id: string) => api<void>(`/members/${id}/resend-invitation`, { method: 'POST' }),
    onSuccess: () => setNotice('Reenviamos la invitación.'),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Equipo"
        description="Nutricionistas, entrenadores y asistentes de la organización."
        actions={manage && !inviting && <Button onClick={() => setInviting(true)}>Invitar</Button>}
      />
      {notice && <Alert tone="info">{notice}</Alert>}
      {(update.error ?? resend.error) && <Alert>{(update.error ?? resend.error)?.message}</Alert>}
      {inviting && roles.data && (
        <InviteForm
          roles={roles.data}
          canGrantOwner={session.membership?.roleKey === 'owner'}
          onDone={(email) => {
            setInviting(false);
            if (email) {
              setNotice(`Le enviamos la invitación a ${email}. El enlace vence en 7 días.`);
              refresh();
            }
          }}
        />
      )}
      {members.error && <Alert>{members.error.message}</Alert>}
      <DataPanel label="Equipo">
        <PanelColumns cols="md:grid-cols-[minmax(0,1fr)_8rem_minmax(0,16rem)]">
          <span>Persona</span>
          <span>Estado</span>
          <span>Rol</span>
        </PanelColumns>
        {members.isPending && <Loading className="p-4" />}
        <ul className="divide-y">
          {members.data?.map((m) => {
            const isMe = m.id === session.membership?.id;
            return (
              <li key={m.id} className="grid gap-3 px-4 py-4 sm:px-5 md:grid-cols-[minmax(0,1fr)_8rem_minmax(0,16rem)] md:items-center md:gap-4">
                <div className="flex min-w-0 items-center gap-3">
                  <Initials name={memberName(m)} className={cn('size-10', m.status === 'active' ? 'bg-primary text-primary-foreground' : undefined)} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">
                      {memberName(m)} {isMe && <span className="text-sm font-normal text-muted-foreground">(vos)</span>}
                    </p>
                    <p className="truncate text-sm text-muted-foreground">
                      {m.email}
                      {m.professionalTitle ? ` · ${m.professionalTitle}` : ''}
                    </p>
                  </div>
                </div>
                <div>
                  <Badge tone={m.status === 'active' ? 'success' : m.status === 'invited' ? 'warning' : 'danger'}>{STATUS_LABEL[m.status]}</Badge>
                </div>
                {manage && !isMe && roles.data ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      aria-label={`Rol de ${memberName(m)}`}
                      className="h-9 w-full sm:w-40"
                      value={m.role.id}
                      disabled={update.isPending}
                      onChange={(e) => update.mutate({ id: m.id, roleId: e.target.value })}
                    >
                      {roles.data
                        .filter((r) => r.key !== 'owner' || session.membership?.roleKey === 'owner' || r.id === m.role.id)
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                    </Select>
                    {m.status === 'invited' && (
                      <Button size="sm" variant="ghost" disabled={resend.isPending} onClick={() => resend.mutate(m.id)}>
                        Reenviar
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={update.isPending}
                      onClick={async () => {
                        if (m.status === 'disabled') update.mutate({ id: m.id, status: 'active' });
                        else if (
                          await confirmDialog({
                            title: `¿Desactivar a ${memberName(m)}?`,
                            description: 'Pierde el acceso de inmediato.',
                            confirmLabel: 'Desactivar',
                            tone: 'danger',
                          })
                        )
                          update.mutate({ id: m.id, status: 'disabled' });
                      }}
                    >
                      {m.status === 'disabled' ? 'Reactivar' : 'Desactivar'}
                    </Button>
                  </div>
                ) : (
                  <span className="text-sm font-medium">{m.role.name}</span>
                )}
              </li>
            );
          })}
        </ul>
        {members.data && (
          <PanelFooter>
            <span>{members.data.length === 1 ? '1 persona' : `${members.data.length} personas`}</span>
          </PanelFooter>
        )}
      </DataPanel>
    </div>
  );
}

const ROLE_ICON: Record<string, LucideIcon> = { owner: Crown, nutritionist: Salad, trainer: Dumbbell, assistant: Headset };

function InviteForm({ roles, canGrantOwner, onDone }: { roles: RoleSummary[]; canGrantOwner: boolean; onDone: (email?: string) => void }) {
  const specialties = useQuery({ queryKey: ['specialties'], queryFn: () => api<Specialty[]>('/specialties'), staleTime: Infinity });
  const choices = roles.filter((r) => r.key !== 'owner' || canGrantOwner);
  const [v, setV] = useState({
    email: '',
    firstName: '',
    lastName: '',
    roleId: choices.find((r) => r.key === 'nutritionist')?.id ?? choices[0]?.id ?? '',
    specialtyCode: '',
    professionalTitle: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const invite = useMutation({
    mutationFn: (input: InviteMemberInput) => api<{ membershipId: string }>('/members/invitations', { method: 'POST', body: input }),
    onSuccess: (_r, input) => {
      celebrate({ title: 'Invitación enviada', description: `Le escribimos a ${input.email}.` });
      onDone(input.email);
    },
    onError: (err) => setErrors(fieldErrorsOf(err)),
  });
  const field = (key: keyof typeof v) => ({
    id: `inv-${key}`,
    value: v[key],
    'aria-invalid': !!errors[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [key]: e.target.value }),
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = inviteMemberSchema.safeParse(v);
    if (!parsed.success) return setErrors(zodFieldErrors(parsed.error));
    setErrors({});
    invite.mutate(parsed.data);
  }

  const roleIcon = (key: string) => ROLE_ICON[key] ?? UserRound;
  return (
    <FormSheet
      onClose={() => onDone()}
      onSubmit={submit}
      icon={UserPlus}
      eyebrow="Equipo"
      title="Invitar a alguien al equipo"
      description="Le llega un correo para elegir su contraseña y entrar."
      progress={filledShare([v.firstName, v.lastName, v.email, v.roleId, v.specialtyCode])}
      pending={invite.isPending}
      error={invite.error && !Object.keys(fieldErrorsOf(invite.error)).length ? invite.error.message : null}
      submitLabel={invite.isPending ? 'Enviando…' : 'Enviar invitación'}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="inv-firstName" label="Nombre" error={errors.firstName}>
          <Input autoFocus {...field('firstName')} />
        </FormField>
        <FormField id="inv-lastName" label="Apellidos" error={errors.lastName}>
          <Input {...field('lastName')} />
        </FormField>
      </div>
      <FormField id="inv-email" label="Correo" error={errors.email}>
        <Input type="email" inputMode="email" {...field('email')} />
      </FormField>
      <FormField id="inv-roleId" label="Rol" group error={errors.roleId}>
        <ChoiceTiles
          name="inv-roleId"
          size="sm"
          columns="sm:grid-cols-2"
          options={choices.map((r) => ({ value: r.id, label: r.name, icon: roleIcon(r.key), tone: 'bg-secondary text-primary' }))}
          value={v.roleId}
          onChange={(id) => setV({ ...v, roleId: id })}
        />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="inv-specialtyCode" label="Especialidad" error={errors.specialtyCode}>
          <Select {...field('specialtyCode')}>
            <option value="">Sin indicar</option>
            {specialties.data?.map((s) => (
              <option key={s.code} value={s.code}>
                {s.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id="inv-professionalTitle" label="Título profesional (opcional)" error={errors.professionalTitle}>
          <Input placeholder="Lic. en Nutrición" {...field('professionalTitle')} />
        </FormField>
      </div>
    </FormSheet>
  );
}
