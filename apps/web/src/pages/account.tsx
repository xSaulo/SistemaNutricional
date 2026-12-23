import type { MfaEnrollment, MfaRecoveryCodes, MfaStatus } from '@sn/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { PasswordInput } from '@/components/form/password';
import { celebrate } from '@/components/form/celebrate';
import { FormField } from '@/components/form-field';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { MfaCodeForm, MfaEnrollForm, RecoveryCodes } from '@/features/account/mfa-parts';
import { useCurrentSession } from '@/features/auth/require-session';
import { api, fieldErrorsOf } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { Initials } from '@/components/ui/avatar';

const STATUS_KEY = ['account-mfa'] as const;

/** «Mi cuenta»: datos de la cuenta y el segundo factor. Sirve al equipo y al portal. */
export function AccountPage() {
  const session = useCurrentSession();
  return (
    <div className="space-y-6">
      <PageHeader title="Mi cuenta" description="Tus datos de ingreso y la seguridad de tu cuenta." />
      <section className="flex flex-col gap-4 rounded-xl border bg-card p-6 shadow-[0_1px_2px_rgb(16_24_40/0.04)] sm:flex-row sm:items-center">
        <Initials name={`${session.user.firstName} ${session.user.lastName}`} className="size-16 text-2xl ring-4 ring-secondary" />
        <div className="min-w-0 flex-1">
          <p className="font-display text-2xl font-bold tracking-tight">
            {session.user.firstName} {session.user.lastName}
          </p>
          <p className="truncate text-sm text-muted-foreground">{session.user.email}</p>
        </div>
        {session.membership?.roleName && <span className="self-start rounded-full bg-secondary px-3 py-1 text-sm font-medium text-secondary-foreground sm:self-center">{session.membership.roleName}</span>}
      </section>
      <MfaCard />
    </div>
  );
}

type Mode = 'idle' | 'enroll' | 'codes' | 'disable';

function MfaCard() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: STATUS_KEY, queryFn: () => api<MfaStatus>('/account/mfa') });
  const [mode, setMode] = useState<Mode>('idle');
  const [shown, setShown] = useState<string[] | null>(null);
  const done = (codes: string[] | null) => {
    if (codes && mode === 'enroll') celebrate({ title: 'Segundo factor activado', description: 'Guardá los códigos de recuperación en un lugar seguro.', big: true });
    setMode('idle');
    setShown(codes);
    void qc.invalidateQueries({ queryKey: STATUS_KEY });
  };

  const enroll = useMutation({
    mutationFn: () => api<MfaEnrollment>('/account/mfa/enroll', { method: 'POST' }),
    onSuccess: () => {
      setShown(null);
      setMode('enroll');
    },
  });
  const confirm = useMutation({
    mutationFn: (code: string) => api<MfaRecoveryCodes>('/account/mfa/confirm', { method: 'POST', body: { code } }),
    onSuccess: (r) => done(r.recoveryCodes),
  });
  const regenerate = useMutation({
    mutationFn: (code: string) => api<MfaRecoveryCodes>('/account/mfa/recovery-codes', { method: 'POST', body: { code } }),
    onSuccess: (r) => done(r.recoveryCodes),
  });

  const s = status.data;
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>Segundo factor</CardTitle>
          {s && <Badge tone={s.enabled ? 'primary' : 'neutral'}>{s.enabled ? 'Activo' : 'Apagado'}</Badge>}
        </div>
        <CardDescription>
          Además de la contraseña, al ingresar se pide un código de 6 números de una app autenticadora en tu teléfono. Si alguien
          consigue tu contraseña, igual no puede entrar.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {status.error && <Alert>{status.error.message}</Alert>}
        {shown && <RecoveryCodes codes={shown} />}

        {s && !s.enabled && mode !== 'enroll' && (
          <div className="space-y-3">
            {s.required && <Alert tone="info">Tu organización pide el segundo factor a todo el equipo.</Alert>}
            {enroll.error && <Alert>{enroll.error.message}</Alert>}
            <Button onClick={() => enroll.mutate()} disabled={enroll.isPending}>
              {enroll.isPending ? 'Preparando…' : 'Activar el segundo factor'}
            </Button>
          </div>
        )}

        {mode === 'enroll' && enroll.data && (
          <div className="space-y-3">
            <MfaEnrollForm enrollment={enroll.data} pending={confirm.isPending} error={confirm.error?.message} onConfirm={(c) => confirm.mutate(c)} />
            <Button variant="ghost" size="sm" onClick={() => setMode('idle')}>
              Cancelar
            </Button>
          </div>
        )}

        {s?.enabled && mode === 'idle' && (
          <div className="space-y-3">
            <p className="text-sm">
              Activo desde el {s.confirmedAt ? formatDate(s.confirmedAt) : '—'}. Te quedan{' '}
              {s.recoveryCodesLeft === 1 ? '1 código de recuperación' : `${s.recoveryCodesLeft} códigos de recuperación`}.
            </p>
            {s.recoveryCodesLeft <= 3 && <Alert tone="info">Te quedan pocos códigos de recuperación. Conviene pedir unos nuevos.</Alert>}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setMode('codes')}>
                Pedir códigos nuevos
              </Button>
              {!s.required && (
                <Button variant="outline" onClick={() => setMode('disable')}>
                  Desactivar
                </Button>
              )}
            </div>
            {s.required && <p className="text-sm text-muted-foreground">Tu organización lo pide a todo el equipo, así que no se puede desactivar.</p>}
          </div>
        )}

        {mode === 'codes' && (
          <div className="max-w-sm space-y-3">
            <p className="text-sm text-muted-foreground">Los códigos anteriores dejan de servir. Escribí un código de la app para confirmar.</p>
            <MfaCodeForm idPrefix="codes" submitLabel="Generar códigos nuevos" pending={regenerate.isPending} error={regenerate.error?.message} onSubmit={(c) => regenerate.mutate(c)} />
            <Button variant="ghost" size="sm" onClick={() => setMode('idle')}>
              Cancelar
            </Button>
          </div>
        )}

        {mode === 'disable' && <DisableForm onDone={() => done(null)} onCancel={() => setMode('idle')} />}
      </CardContent>
    </Card>
  );
}

function DisableForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const disable = useMutation({
    mutationFn: () => api<void>('/account/mfa/disable', { method: 'POST', body: { password, code } }),
    onSuccess: onDone,
  });
  const errors = disable.error ? fieldErrorsOf(disable.error) : {};
  return (
    <form
      className="max-w-sm space-y-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        disable.mutate();
      }}
    >
      <p className="text-sm text-muted-foreground">Para desactivarlo escribí tu contraseña y un código de la app (o uno de recuperación).</p>
      {disable.error && Object.keys(errors).length === 0 && <Alert>{disable.error.message}</Alert>}
      <FormField id="disable-password" label="Contraseña" error={errors.password}>
        <PasswordInput id="disable-password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </FormField>
      <FormField id="disable-code" label="Código" error={errors.code}>
        <Input id="disable-code" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" />
      </FormField>
      <div className="flex gap-2">
        <Button type="submit" disabled={disable.isPending}>
          {disable.isPending ? 'Desactivando…' : 'Desactivar'}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
