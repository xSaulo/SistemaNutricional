import { zodResolver } from '@hookform/resolvers/zod';
import { type ForgotPasswordInput, forgotPasswordSchema } from '@sn/shared';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AuthLayout } from '@/layouts/auth-layout';
import { api } from '@/lib/api';

export function ForgotPasswordPage() {
  const form = useForm<ForgotPasswordInput>({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { email: '' } });
  const request = useMutation({
    mutationFn: (input: ForgotPasswordInput) => api<{ message: string }>('/auth/forgot-password', { method: 'POST', body: input }),
  });

  if (request.isSuccess) {
    return (
      <AuthLayout title="Revisá tu correo">
        <div className="space-y-4">
          <Alert tone="info">{request.data.message}</Alert>
          <p className="text-sm text-muted-foreground">El enlace vence en una hora. Si no llega, revisá la carpeta de correo no deseado.</p>
          <Link to="/ingresar" className="text-sm text-primary hover:underline">
            Volver a ingresar
          </Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Recuperar contraseña" description="Te enviamos un enlace para elegir una contraseña nueva.">
      <form className="space-y-4" noValidate onSubmit={form.handleSubmit((v) => request.mutate(v))}>
        {request.error && <Alert>{request.error.message}</Alert>}
        <FormField id="email" label="Correo" error={form.formState.errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" inputMode="email" {...form.register('email')} />
        </FormField>
        <Button type="submit" className="w-full" disabled={request.isPending}>
          {request.isPending ? 'Enviando…' : 'Enviar enlace'}
        </Button>
        <Link to="/ingresar" className="block text-center text-sm text-primary hover:underline">
          Volver a ingresar
        </Link>
      </form>
    </AuthLayout>
  );
}
