import { zodResolver } from '@hookform/resolvers/zod';
import { type LoginInput, loginSchema, type SessionInfo } from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { homeFor, SESSION_KEY, useSession } from '@/features/auth/session';
import { AuthLayout } from '@/layouts/auth-layout';
import { api } from '@/lib/api';

export function LoginPage() {
  const session = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const form = useForm<LoginInput>({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });

  const login = useMutation({
    mutationFn: (input: LoginInput) => api<SessionInfo>('/auth/login', { method: 'POST', body: input }),
    onSuccess: (info) => {
      qc.setQueryData(SESSION_KEY, info);
      const from = (location.state as { from?: string } | null)?.from;
      const home = homeFor(info.kind);
      navigate(from?.startsWith(home) ? from : home, { replace: true });
    },
  });

  if (session.data) return <Navigate to={homeFor(session.data.kind)} replace />;
  const { errors } = form.formState;

  return (
    <AuthLayout title="Ingresar" description="Usá el correo y la contraseña de tu cuenta.">
      <form className="space-y-4" noValidate onSubmit={form.handleSubmit((v) => login.mutate(v))}>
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
          <Input id="password" type="password" autoComplete="current-password" aria-invalid={!!errors.password} {...form.register('password')} />
        </FormField>
        <Button type="submit" className="w-full" disabled={login.isPending}>
          {login.isPending ? 'Ingresando…' : 'Ingresar'}
        </Button>
      </form>
    </AuthLayout>
  );
}
