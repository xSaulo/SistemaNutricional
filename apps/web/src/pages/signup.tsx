import { type SignupInput, type SignupResult, signupSchema, type SlugAvailability, suggestSlug } from '@sn/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, fieldErrorsOf } from '@/lib/api';

/** Valor que cambia solo cuando el usuario deja de escribir. */
function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Registro de una organización nueva con 15 días de prueba gratis. Va en la dirección de la plataforma. */
export function SignupPage() {
  const form = useForm<SignupInput>({
    resolver: zodResolver(signupSchema),
    defaultValues: { organizationName: '', slug: '', firstName: '', lastName: '', email: '', password: '' },
  });
  const slugTouched = useRef(false);
  const orgName = form.watch('organizationName');
  const slug = form.watch('slug');

  useEffect(() => {
    if (!slugTouched.current) form.setValue('slug', suggestSlug(orgName));
  }, [orgName, form]);

  const debouncedSlug = useDebounced(slug, 400);
  const availability = useQuery({
    queryKey: ['slug-availability', debouncedSlug],
    queryFn: () => api<SlugAvailability>(`/public/slug-availability?slug=${encodeURIComponent(debouncedSlug)}`),
    enabled: debouncedSlug.length >= 3,
    staleTime: 30_000,
  });

  const signup = useMutation({
    mutationFn: (input: SignupInput) => api<SignupResult>('/public/signup', { method: 'POST', body: input }),
    onError: (err) => {
      for (const [field, message] of Object.entries(fieldErrorsOf(err))) form.setError(field as keyof SignupInput, { message });
    },
  });

  const { errors } = form.formState;
  const host = window.location.host;
  const slugHint =
    debouncedSlug.length < 3
      ? 'Usá minúsculas, números y guiones.'
      : availability.data
        ? availability.data.available
          ? 'Disponible.'
          : (availability.data.reason ?? 'Ya está en uso.')
        : 'Revisando…';

  if (signup.data) {
    const url = signup.data.loginUrl;
    return (
      <PlatformLayout>
        <h1 className="text-xl font-semibold">Tu organización está lista</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Tenés 15 días de prueba gratis. Te enviamos un correo para confirmar tu dirección.
        </p>
        <p className="mt-4 text-sm">Tu equipo y tus clientes entran por esta dirección. Guardala:</p>
        <p className="mt-1 break-all rounded-md bg-muted px-3 py-2 font-mono text-sm">{url}</p>
        <Button className="mt-6 w-full" onClick={() => window.location.assign(`${url}/ingresar`)}>
          Ir a ingresar
        </Button>
      </PlatformLayout>
    );
  }

  return (
    <PlatformLayout>
      <h1 className="text-xl font-semibold">Probá gratis 15 días</h1>
      <p className="mt-1 text-sm text-muted-foreground">Creá el espacio de tu consulta. No pedimos tarjeta.</p>
      <form className="mt-6 space-y-4" noValidate onSubmit={form.handleSubmit((v) => signup.mutate(v))}>
        {signup.error && !Object.keys(fieldErrorsOf(signup.error)).length && <Alert>{signup.error.message}</Alert>}
        <FormField id="organizationName" label="Nombre de la consulta o clínica" error={errors.organizationName?.message}>
          <Input id="organizationName" autoComplete="organization" aria-invalid={!!errors.organizationName} {...form.register('organizationName')} />
        </FormField>
        <FormField id="slug" label="Dirección" error={errors.slug?.message}>
          <div className="flex items-center gap-1">
            <Input
              id="slug"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={!!errors.slug}
              aria-describedby="slug-hint"
              {...form.register('slug', { onChange: () => (slugTouched.current = true) })}
            />
            <span className="shrink-0 text-sm text-muted-foreground">.{host.replace(/^www\./, '')}</span>
          </div>
          {!errors.slug && (
            <p id="slug-hint" className="text-sm text-muted-foreground">
              {slugHint}
            </p>
          )}
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="firstName" label="Nombre" error={errors.firstName?.message}>
            <Input id="firstName" autoComplete="given-name" aria-invalid={!!errors.firstName} {...form.register('firstName')} />
          </FormField>
          <FormField id="lastName" label="Apellidos" error={errors.lastName?.message}>
            <Input id="lastName" autoComplete="family-name" aria-invalid={!!errors.lastName} {...form.register('lastName')} />
          </FormField>
        </div>
        <FormField id="email" label="Correo" error={errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" inputMode="email" aria-invalid={!!errors.email} {...form.register('email')} />
        </FormField>
        <FormField id="password" label="Contraseña" error={errors.password?.message}>
          <Input id="password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} {...form.register('password')} />
        </FormField>
        <p className="text-xs text-muted-foreground">Si ya tenés cuenta en otra organización, usá la misma contraseña.</p>
        <Button type="submit" className="w-full" disabled={signup.isPending}>
          {signup.isPending ? 'Creando…' : 'Crear mi organización'}
        </Button>
      </form>
    </PlatformLayout>
  );
}

function PlatformLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-muted px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <p className="text-center text-lg font-semibold">Sistema Nutricional</p>
        <div className="rounded-lg border bg-card p-6 shadow-sm">{children}</div>
      </div>
    </main>
  );
}
