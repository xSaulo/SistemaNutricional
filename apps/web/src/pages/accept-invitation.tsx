import { type InvitationInfo, newPasswordSchema, type SessionInfo } from '@sn/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { PasswordInput, PasswordStrength } from '@/components/form/password';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { homeFor, SESSION_KEY } from '@/features/auth/session';
import { AuthLayout } from '@/layouts/auth-layout';
import { api } from '@/lib/api';

/** Aceptar la invitación al equipo o al portal del cliente. */
export function AcceptInvitationPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);

  const info = useQuery({
    queryKey: ['invitation', token],
    queryFn: () => api<InvitationInfo>(`/auth/invitation?token=${encodeURIComponent(token)}`),
    enabled: !!token,
    retry: false,
  });

  const accept = useMutation({
    mutationFn: (body: { token: string; password?: string }) =>
      api<{ session: SessionInfo | null }>('/auth/accept-invitation', { method: 'POST', body }),
    onSuccess: ({ session }) => {
      if (session) {
        qc.setQueryData(SESSION_KEY, session);
        navigate(homeFor(session.kind), { replace: true });
      }
    },
  });

  if (!token || info.isError) {
    return (
      <AuthLayout title="Invitación no válida" description={info.error?.message ?? 'Al enlace le falta información.'}>
        <p className="text-sm">Pedile a quien te invitó que te envíe una invitación nueva.</p>
      </AuthLayout>
    );
  }
  if (info.isPending) return <AuthLayout title="Revisando la invitación…">{null}</AuthLayout>;

  const data = info.data;
  if (accept.data && !accept.data.session) {
    return (
      <AuthLayout title="Invitación aceptada" description={`Ya sos parte de ${data.organizationName}.`}>
        <Link to="/ingresar" className={buttonVariants({ className: 'w-full' })}>
          Ingresar con mi contraseña
        </Link>
      </AuthLayout>
    );
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (data.needsPassword) {
      const parsed = newPasswordSchema.safeParse(password);
      if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'La contraseña no es válida.');
      if (password !== confirm) return setError('Las contraseñas no coinciden.');
      accept.mutate({ token, password });
    } else accept.mutate({ token });
  }

  const what = data.kind === 'client' ? 'tu portal' : 'su equipo';
  return (
    <AuthLayout title={`Hola, ${data.firstName}`} description={`${data.organizationName} te invitó a ${what}. Vas a entrar con ${data.email}.`}>
      <form className="space-y-4" noValidate onSubmit={submit}>
        {(error ?? accept.error) && <Alert>{error ?? accept.error?.message}</Alert>}
        {data.needsPassword ? (
          <>
            <FormField id="password" label="Elegí una contraseña">
              <PasswordInput id="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              <div className="mt-2">
                <PasswordStrength value={password} />
              </div>
            </FormField>
            <FormField id="confirm" label="Repetila">
              <PasswordInput id="confirm" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </FormField>
            <p className="text-xs text-muted-foreground">Al menos 10 caracteres. Si ya tenías sesión abierta en otro lado, se cierra.</p>
          </>
        ) : (
          <p className="text-sm">Ya tenés cuenta. Aceptá y después ingresá con tu contraseña de siempre.</p>
        )}
        <Button type="submit" className="w-full" disabled={accept.isPending}>
          {accept.isPending ? 'Aceptando…' : 'Aceptar invitación'}
        </Button>
      </form>
    </AuthLayout>
  );
}
