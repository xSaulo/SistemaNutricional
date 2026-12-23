import { zodResolver } from '@hookform/resolvers/zod';
import { isMfaChallenge, type LoginInput, type LoginResult, loginSchema, type MfaChallenge, type MfaEnrollment, type MfaSetupResult, type SessionInfo } from '@sn/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { PasswordInput } from '@/components/form/password';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MfaCodeForm, MfaEnrollForm, RecoveryCodes } from '@/features/account/mfa-parts';
import { homeFor, SESSION_KEY, useSession } from '@/features/auth/session';
import { AuthLayout } from '@/layouts/auth-layout';
import { api, ApiError } from '@/lib/api';

/** Un reto vencido se arregla volviendo a la contraseña. */
const expired = (err: unknown) => err instanceof ApiError && err.code === 'invalid_token';

export function LoginPage() {
  const session = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const [challenge, setChallenge] = useState<MfaChallenge | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const form = useForm<LoginInput>({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });

  const enter = (info: SessionInfo) => {
    qc.setQueryData(SESSION_KEY, info);
    const from = (location.state as { from?: string } | null)?.from;
    const home = homeFor(info.kind);
    navigate(from?.startsWith(home) ? from : home, { replace: true });
  };
  const restart = () => {
    setChallenge(null);
    setNotice('Pasó demasiado tiempo. Ingresá de nuevo con tu correo y contraseña.');
  };

  const login = useMutation({
    mutationFn: (input: LoginInput) => api<LoginResult>('/auth/login', { method: 'POST', body: input }),
    onSuccess: (r) => {
      setNotice(null);
      if (isMfaChallenge(r)) setChallenge(r);
      else enter(r);
    },
  });

  if (session.data) return <Navigate to={homeFor(session.data.kind)} replace />;

  if (challenge?.mfa === 'verify') {
    return <VerifyStep challenge={challenge.challenge} onDone={enter} onExpired={restart} onBack={() => setChallenge(null)} />;
  }
  if (challenge?.mfa === 'setup') {
    return <SetupStep challenge={challenge.challenge} onDone={enter} onExpired={restart} onBack={() => setChallenge(null)} />;
  }

  const { errors } = form.formState;
  return (
    <AuthLayout title="Ingresar" description="Usá el correo y la contraseña de tu cuenta.">
      <form className="space-y-4" noValidate onSubmit={form.handleSubmit((v) => login.mutate(v))}>
        {notice && <Alert tone="info">{notice}</Alert>}
        {login.error && <Alert>{login.error.message}</Alert>}
        <FormField id="email" label="Correo" error={errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" inputMode="email" aria-invalid={!!errors.email} {...form.register('email')} />
        </FormField>
        <FormField
          id="password"
          label="Contraseña"
          error={errors.password?.message}
          aside={
            <Link to="/recuperar" className="text-sm text-primary hover:underline">
              ¿La olvidaste?
            </Link>
          }
        >
          <PasswordInput id="password" autoComplete="current-password" aria-invalid={!!errors.password} {...form.register('password')} />
        </FormField>
        <Button type="submit" className="w-full" disabled={login.isPending}>
          {login.isPending ? 'Ingresando…' : 'Ingresar'}
        </Button>
      </form>
    </AuthLayout>
  );
}

interface StepProps {
  challenge: string;
  onDone: (info: SessionInfo) => void;
  onExpired: () => void;
  onBack: () => void;
}

function BackLink({ onBack }: { onBack: () => void }) {
  return (
    <button type="button" className="text-sm text-primary hover:underline" onClick={onBack}>
      Volver al correo y la contraseña
    </button>
  );
}

/** Segundo paso: el código de la app o uno de recuperación. */
function VerifyStep({ challenge, onDone, onExpired, onBack }: StepProps) {
  const verify = useMutation({
    mutationFn: (code: string) => api<SessionInfo>('/auth/mfa/verify', { method: 'POST', body: { challenge, code } }),
    onSuccess: onDone,
    onError: (err) => expired(err) && onExpired(),
  });
  return (
    <AuthLayout title="Código de verificación" description="Escribí el código de 6 números de tu app autenticadora.">
      <div className="space-y-4">
        <MfaCodeForm submitLabel="Ingresar" pending={verify.isPending} error={verify.error?.message} onSubmit={(c) => verify.mutate(c)} />
        <p className="text-sm text-muted-foreground">Si no tenés el teléfono, escribí uno de tus códigos de recuperación.</p>
        <BackLink onBack={onBack} />
      </div>
    </AuthLayout>
  );
}

/** La organización exige el segundo factor: se configura antes de entrar. */
function SetupStep({ challenge, onDone, onExpired, onBack }: StepProps) {
  const [result, setResult] = useState<MfaSetupResult | null>(null);
  const enrollment = useQuery({
    queryKey: ['mfa-setup', challenge],
    queryFn: () => api<MfaEnrollment>('/auth/mfa/setup', { method: 'POST', body: { challenge } }),
    staleTime: Infinity,
    retry: false,
  });
  const confirm = useMutation({
    mutationFn: (code: string) => api<MfaSetupResult>('/auth/mfa/setup/confirm', { method: 'POST', body: { challenge, code } }),
    onSuccess: setResult,
    onError: (err) => expired(err) && onExpired(),
  });
  const setupExpired = expired(enrollment.error);
  useEffect(() => {
    if (setupExpired) onExpired();
  }, [setupExpired, onExpired]);

  if (result) {
    return (
      <AuthLayout title="Segundo factor activo" description="Ya podés entrar. Antes, guardá tus códigos de recuperación.">
        <div className="space-y-4">
          <RecoveryCodes codes={result.recoveryCodes} />
          <Button className="w-full" onClick={() => onDone(result.session)}>
            Ya los guardé, continuar
          </Button>
        </div>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title="Activá el segundo factor" description="Tu organización lo pide a todo el equipo. Se configura una sola vez.">
      <div className="space-y-4">
        {enrollment.isPending && <p className="text-sm text-muted-foreground">Preparando…</p>}
        {enrollment.error && !expired(enrollment.error) && <Alert>{enrollment.error.message}</Alert>}
        {enrollment.data && <MfaEnrollForm enrollment={enrollment.data} pending={confirm.isPending} error={confirm.error?.message} onConfirm={(c) => confirm.mutate(c)} />}
        <BackLink onBack={onBack} />
      </div>
    </AuthLayout>
  );
}
