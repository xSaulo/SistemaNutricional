import { type SignupInput, type SignupResult, signupSchema, type SlugAvailability, suggestSlug } from '@sn/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Activity, Check } from 'lucide-react';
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

/** Registro de una organización nueva, activa y sin prueba (D139). Va en la dirección de la plataforma. */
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
        <h1 className="font-display text-3xl font-extrabold tracking-tight">Tu organización está lista</h1>
        <p className="mt-2 text-muted-foreground">
          Te enviamos un correo para confirmar tu dirección.
        </p>
        <p className="mt-4 text-sm">Tu equipo y tus clientes entran por esta dirección. Guardala:</p>
        <p className="mt-1 break-all rounded-xl bg-secondary px-3 py-2.5 font-mono font-semibold text-secondary-foreground text-sm">{url}</p>
        <Button className="mt-6 w-full" onClick={() => window.location.assign(`${url}/ingresar`)}>
          Ir a ingresar
        </Button>
      </PlatformLayout>
    );
  }

  return (
    <PlatformLayout>
      <h1 className="font-display text-3xl font-extrabold tracking-tight">Creá el espacio de tu consulta</h1>
      <p className="mt-2 text-muted-foreground">Con estos datos queda lista la dirección para tu equipo y tus clientes.</p>
      <form className="mt-7 space-y-4" noValidate onSubmit={form.handleSubmit((v) => signup.mutate(v))}>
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

const SELLING_POINTS = [
  'Expediente, mediciones y cálculos de cada cliente',
  'Planes alimenticios y rutinas con versiones',
  'App del cliente para marcar su día y ver su avance',
  'Citas, recordatorios, cuestionario semanal y chat',
];

/** Marco del registro: lo que ofrece la plataforma a la izquierda y el formulario al lado (D138). */
function PlatformLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background lg:flex-row">
      <aside className="relative overflow-hidden bg-ink px-6 py-6 text-ink-foreground lg:flex lg:w-[46%] lg:flex-col lg:gap-10 lg:p-12">
        <div className="flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-accent text-accent-foreground">
            <Activity className="size-5" strokeWidth={2.6} aria-hidden />
          </div>
          <p className="font-display text-lg font-extrabold">Sistema Nutricional</p>
        </div>
        <div className="hidden space-y-8 lg:block">
          <p className="max-w-md font-display text-5xl font-extrabold leading-[1.02] tracking-tight text-balance">Tu consulta completa, en una sola app.</p>
          <ul className="space-y-3">
            {SELLING_POINTS.map((point) => (
              <li key={point} className="flex items-start gap-3 text-ink-muted">
                <span className="mt-0.5 grid size-6 flex-none place-items-center rounded-full bg-accent text-accent-foreground">
                  <Check className="size-3.5" strokeWidth={3} aria-hidden />
                </span>
                {point}
              </li>
            ))}
          </ul>
        </div>
      </aside>
      <main className="flex flex-1 items-start justify-center px-4 py-8 sm:py-12 lg:items-center lg:px-8">
        <div className="w-full max-w-md">{children}</div>
      </main>
    </div>
  );
}
