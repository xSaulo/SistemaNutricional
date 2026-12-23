import { zodResolver } from '@hookform/resolvers/zod';
import { newPasswordSchema } from '@sn/shared';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { PasswordInput, PasswordStrength } from '@/components/form/password';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { AuthLayout } from '@/layouts/auth-layout';
import { api } from '@/lib/api';

const formSchema = z
  .object({ password: newPasswordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], error: 'Las contraseñas no coinciden.' });
type FormValues = z.infer<typeof formSchema>;

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('token') ?? '';
  const form = useForm<FormValues>({ resolver: zodResolver(formSchema), defaultValues: { password: '', confirm: '' } });
  const reset = useMutation({
    mutationFn: (v: FormValues) => api<void>('/auth/reset-password', { method: 'POST', body: { token, password: v.password } }),
  });

  if (!token) {
    return (
      <AuthLayout title="Enlace incompleto">
        <p className="text-sm text-muted-foreground">Abrí el enlace completo que te enviamos por correo, o pedí uno nuevo.</p>
        <Link to="/recuperar" className="mt-4 block text-sm text-primary hover:underline">
          Pedir un enlace nuevo
        </Link>
      </AuthLayout>
    );
  }

  if (reset.isSuccess) {
    return (
      <AuthLayout title="Contraseña actualizada">
        <p className="text-sm text-muted-foreground">Por seguridad cerramos tus sesiones abiertas. Ingresá con tu contraseña nueva.</p>
        <Button className="mt-4 w-full" onClick={() => navigate("/ingresar", { replace: true })}>
          Ingresar
        </Button>
      </AuthLayout>
    );
  }

  const { errors } = form.formState;
  return (
    <AuthLayout title="Elegí una contraseña nueva" description="Al menos 10 caracteres, con letras y números.">
      <form className="space-y-4" noValidate onSubmit={form.handleSubmit((v) => reset.mutate(v))}>
        {reset.error && (
          <Alert>
            {reset.error.message}{' '}
            <Link to="/recuperar" className="underline">
              Pedir otro enlace
            </Link>
          </Alert>
        )}
        <FormField id="password" label="Contraseña nueva" error={errors.password?.message}>
          <PasswordInput id="password" autoComplete="new-password" {...form.register('password')} />
          <div className="mt-2">
            <PasswordStrength value={form.watch('password') ?? ''} />
          </div>
        </FormField>
        <FormField id="confirm" label="Repetila" error={errors.confirm?.message}>
          <PasswordInput id="confirm" autoComplete="new-password" {...form.register('confirm')} />
        </FormField>
        <Button type="submit" className="w-full" disabled={reset.isPending}>
          {reset.isPending ? 'Guardando…' : 'Guardar contraseña'}
        </Button>
      </form>
    </AuthLayout>
  );
}
