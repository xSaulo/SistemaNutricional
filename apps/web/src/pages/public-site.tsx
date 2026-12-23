import { formatMoney, leadInputSchema, type PublicSite, SOCIAL_NETWORK_LABELS, SOCIAL_NETWORKS } from '@sn/shared';
import { Activity, Dumbbell, Salad } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router';
import { celebrate } from '@/components/form/celebrate';
import { FormField } from '@/components/form-field';
import { FullPageMessage } from '@/components/full-page-message';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { OrganizationLogo } from '@/features/organization/organization';
import { usePublicSite, useSendLead } from '@/features/site/queries';
import { fieldErrorsOf } from '@/lib/api';
import { zodFieldErrors } from '@/lib/zod-errors';

/** Título y descripción de la pestaña y de los buscadores (D120: la página se arma en el navegador). */
function useSeo(site: PublicSite) {
  useEffect(() => {
    document.title = site.seoTitle;
    let meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'description';
      document.head.appendChild(meta);
    }
    meta.content = site.seoDescription ?? site.headline ?? '';
  }, [site]);
}

function paragraphs(text: string | null): string[] {
  return (text ?? '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function whatsappUrl(number: string): string {
  return `https://wa.me/${number.replace(/\D/g, '')}`;
}

function price(s: PublicSite['services'][number]): string | null {
  if (s.price == null) return null;
  return formatMoney(Number(s.price), s.currency ?? 'CRC');
}

function ContactForm({ site }: { site: PublicSite }) {
  const send = useSendLead();
  const [form, setForm] = useState({ fullName: '', email: '', phone: '', message: '', serviceId: '', website: '' });
  const [consent, setConsent] = useState(false);
  const [local, setLocal] = useState<Record<string, string>>({});
  const errors = { ...fieldErrorsOf(send.error), ...local };
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = leadInputSchema.safeParse({ ...form, consentContact: consent || undefined });
    if (!parsed.success) return setLocal(zodFieldErrors(parsed.error));
    setLocal({});
    send.mutate({ ...form, consentContact: true }, { onSuccess: () => celebrate({ title: '¡Listo, recibimos tus datos!', description: `${site.name} te va a contactar pronto.`, big: true }) });
  }

  if (send.isSuccess) {
    return (
      <div className="animate-pop flex flex-col items-center gap-3 rounded-2xl bg-secondary p-6 text-center">
        <span className="animate-ring grid size-14 place-items-center rounded-full bg-primary text-primary-foreground">
          <svg viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path className="draw-check" d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </span>
        <p className="text-lg font-bold">Gracias</p>
        <p className="text-sm text-muted-foreground">Recibimos tus datos y te vamos a contactar pronto.</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <FormField id="lead-name" label="Nombre completo" error={errors.fullName}>
        <Input id="lead-name" autoComplete="name" maxLength={120} value={form.fullName} onChange={set('fullName')} aria-invalid={!!errors.fullName} />
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id="lead-email" label="Correo" error={errors.email}>
          <Input id="lead-email" type="email" autoComplete="email" value={form.email} onChange={set('email')} aria-invalid={!!errors.email} />
        </FormField>
        <FormField id="lead-phone" label="Teléfono" error={errors.phone}>
          <Input id="lead-phone" type="tel" autoComplete="tel" maxLength={40} value={form.phone} onChange={set('phone')} aria-invalid={!!errors.phone} />
        </FormField>
      </div>
      {site.services.length > 0 && (
        <FormField id="lead-service" label="Me interesa (opcional)">
          <Select id="lead-service" value={form.serviceId} onChange={set('serviceId')}>
            <option value="">Todavía no sé</option>
            {site.services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </FormField>
      )}
      <FormField id="lead-message" label="Mensaje (opcional)" error={errors.message}>
        <Textarea id="lead-message" rows={3} maxLength={1000} value={form.message} onChange={set('message')} />
      </FormField>
      {/* Trampa para robots: una persona no ve este campo. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor="lead-website">No llenar</label>
        <input id="lead-website" tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} />
      </div>
      <div className="flex items-start gap-2">
        <input id="lead-consent" type="checkbox" className="mt-0.5 size-4" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <Label htmlFor="lead-consent" className="font-normal">
          Acepto que {site.name} use estos datos para contactarme sobre mi consulta.
        </Label>
      </div>
      {errors.consentContact && <p className="text-sm text-destructive">{errors.consentContact}</p>}
      {send.error && !Object.keys(fieldErrorsOf(send.error)).length && <Alert>{send.error.message}</Alert>}
      <Button type="submit" className="h-12 w-full" disabled={send.isPending}>
        Enviar solicitud
      </Button>
    </form>
  );
}

const SERVICE_ICONS = [
  { Icon: Salad, box: 'bg-secondary text-primary' },
  { Icon: Dumbbell, box: 'bg-warning-soft text-warning-soft-foreground' },
  { Icon: Activity, box: 'bg-info-soft text-info-soft-foreground' },
];

const STEPS = [
  { title: 'Pedís tu cita', text: 'Dejás tus datos aquí y te escribimos para coordinar.' },
  { title: 'Recibís tu plan', text: 'Después de la evaluación tenés tu plan y tu rutina en la app.' },
  { title: 'Mirás tu avance', text: 'Marcás tu día, contestás el cuestionario y vemos juntos el progreso.' },
];

function SiteView({ site }: { site: PublicSite }) {
  useSeo(site);
  const links = SOCIAL_NETWORKS.filter((n) => site.socialLinks[n]);
  const hasContact = site.contactEmail || site.contactPhone || site.whatsapp || site.address || links.length > 0;
  const withForm = site.sections.includes('contact_form');
  const services = site.sections.includes('services') ? site.services : [];
  const [lead, ...more] = paragraphs(site.about);
  const linkClass = 'font-semibold text-primary underline-offset-2 hover:underline';

  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-20 border-b bg-card/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <OrganizationLogo className="size-9 text-sm" />
            <p className="truncate text-lg font-semibold">{site.name}</p>
          </div>
          <nav aria-label="Secciones" className="hidden gap-6 text-sm text-muted-foreground md:flex">
            {services.length > 0 && (
              <a href="#servicios" className="hover:text-foreground">
                Servicios
              </a>
            )}
            <a href="#como" className="hover:text-foreground">
              Cómo funciona
            </a>
            {(withForm || hasContact) && (
              <a href="#contacto" className="hover:text-foreground">
                Contacto
              </a>
            )}
          </nav>
          <Link to="/ingresar" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            Ingresar
          </Link>
        </div>
      </header>

      <section className="border-b bg-gradient-to-b from-secondary to-background px-4 py-14 sm:px-6 sm:py-20">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-10 lg:gap-14">
          <div className="flex min-w-0 flex-[1_1_28rem] flex-col gap-6">
            <span className="inline-flex items-center gap-1.5 self-start rounded-full border border-primary/20 bg-card px-3 py-1 text-xs font-semibold text-primary">
              <Salad aria-hidden className="size-3.5" />
              Nutrición y entrenamiento
            </span>
            <h1 className="text-4xl font-bold leading-[1.05] tracking-tight text-balance sm:text-5xl lg:text-6xl">{site.headline || site.name}</h1>
            {lead && <p className="max-w-xl whitespace-pre-line text-lg leading-relaxed text-muted-foreground">{lead}</p>}
            <div className="flex flex-wrap gap-3">
              {withForm && (
                <a href="#contacto" className={cn(buttonVariants(), 'h-12 px-6 text-base')}>
                  Pedir mi primera cita
                </a>
              )}
              {services.length > 0 && (
                <a href="#servicios" className={cn(buttonVariants({ variant: 'outline' }), 'h-12 px-6 text-base')}>
                  Ver servicios
                </a>
              )}
            </div>
          </div>
          <div className="w-full max-w-md flex-[1_1_20rem]" aria-hidden>
            <div className="space-y-3 rounded-2xl border bg-card p-5 shadow-xl shadow-primary/5">
              <div className="flex items-center gap-4">
                <div className="grid size-20 flex-none place-items-center rounded-full" style={{ background: 'conic-gradient(var(--primary) 0 75%, var(--secondary) 75% 100%)' }}>
                  <div className="grid size-[3.75rem] place-items-center rounded-full bg-card text-xl font-bold">75%</div>
                </div>
                <div className="space-y-1">
                  <p className="font-semibold">Tu día, en tu teléfono</p>
                  <p className="text-sm text-muted-foreground">Marcás comidas, agua y entrenos en segundos.</p>
                </div>
              </div>
              <ul className="space-y-2 text-sm">
                {[
                  ['Desayuno', 'Cumplido', 'bg-secondary text-secondary-foreground'],
                  ['Agua', '1,5 de 2 L', 'bg-info-soft text-info-soft-foreground'],
                  ['Entreno de piernas', 'Hoy', 'bg-warning-soft text-warning-soft-foreground'],
                ].map(([label, tag, tone]) => (
                  <li key={label} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                    <span className="font-medium">{label}</span>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${tone}`}>{tag}</span>
                  </li>
                ))}
              </ul>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1 rounded-lg bg-muted p-3">
                  <p className="text-sm font-semibold">Cada semana</p>
                  <p className="text-xs text-muted-foreground">Un cuestionario corto y ajustes a tu plan</p>
                </div>
                <div className="space-y-1 rounded-lg bg-muted p-3">
                  <p className="text-sm font-semibold">Chat directo</p>
                  <p className="text-xs text-muted-foreground">Con tu nutricionista o entrenador</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {more.length > 0 && (
        <section className="px-4 pt-16 sm:px-6" aria-labelledby="nosotros">
          <div className="mx-auto max-w-3xl space-y-4">
            <h2 id="nosotros" className="text-3xl font-bold tracking-tight">
              Quiénes somos
            </h2>
            {more.map((p, i) => (
              <p key={i} className="whitespace-pre-line text-lg leading-relaxed text-muted-foreground">
                {p}
              </p>
            ))}
          </div>
        </section>
      )}

      {services.length > 0 && (
        <section id="servicios" className="px-4 pt-16 sm:px-6 sm:pt-20" aria-labelledby="servicios-titulo">
          <div className="mx-auto max-w-6xl space-y-7">
            <h2 id="servicios-titulo" className="text-3xl font-bold tracking-tight">
              Servicios
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {services.map((s, i) => {
                const { Icon, box } = SERVICE_ICONS[i % SERVICE_ICONS.length]!;
                const meta = [s.durationMin ? `${s.durationMin} min` : null, price(s)].filter(Boolean).join(' · ');
                return (
                  <article key={s.id} className="flex flex-col gap-3 rounded-xl border bg-card p-6 shadow-[0_1px_2px_rgb(16_24_40/0.04)]">
                    <div className={`grid size-12 place-items-center rounded-xl ${box}`}>
                      <Icon className="size-6" aria-hidden />
                    </div>
                    <h3 className="text-xl font-semibold leading-tight">{s.name}</h3>
                    {s.description && <p className="whitespace-pre-line leading-relaxed text-muted-foreground">{s.description}</p>}
                    {meta && <p className="mt-auto self-start rounded-full bg-secondary px-3 py-1 text-sm font-semibold text-secondary-foreground">{meta}</p>}
                  </article>
                );
              })}
            </div>
          </div>
        </section>
      )}

      <section id="como" className="px-4 py-16 sm:px-6 sm:py-20" aria-label="Cómo funciona">
        <ol className="mx-auto grid max-w-6xl gap-6 sm:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className="space-y-2.5 p-2">
              <p className="grid size-11 place-items-center rounded-full bg-primary text-lg font-bold text-primary-foreground" aria-hidden>
                {i + 1}
              </p>
              <p className="text-lg font-bold">{step.title}</p>
              <p className="leading-relaxed text-muted-foreground">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {(withForm || hasContact) && (
        <section id="contacto" className="px-4 pb-16 sm:px-6 sm:pb-20" aria-labelledby="contacto-titulo">
          <div className="mx-auto flex max-w-6xl flex-wrap gap-8 rounded-2xl border border-primary/15 bg-secondary p-6 sm:p-10">
            <div className="flex min-w-0 flex-[1_1_18rem] flex-col gap-4">
              <h2 id="contacto-titulo" className="text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
                ¿Empezamos?
              </h2>
              {withForm && <p className="text-lg leading-relaxed text-muted-foreground">Contanos qué buscás y te escribimos para coordinar.</p>}
              {hasContact && (
                <div className="space-y-1.5 pt-2">
                  {site.address && <p className="whitespace-pre-line">{site.address}</p>}
                  {site.contactPhone && (
                    <p>
                      <a className={linkClass} href={`tel:${site.contactPhone.replace(/[^\d+]/g, '')}`}>
                        {site.contactPhone}
                      </a>
                    </p>
                  )}
                  {site.whatsapp && (
                    <p>
                      <a className={linkClass} href={whatsappUrl(site.whatsapp)} target="_blank" rel="noopener noreferrer">
                        WhatsApp {site.whatsapp}
                      </a>
                    </p>
                  )}
                  {site.contactEmail && (
                    <p>
                      <a className={linkClass} href={`mailto:${site.contactEmail}`}>
                        {site.contactEmail}
                      </a>
                    </p>
                  )}
                  {links.length > 0 && (
                    <p className="flex flex-wrap gap-4">
                      {links.map((n) => (
                        <a key={n} className={linkClass} href={site.socialLinks[n]} target="_blank" rel="noopener noreferrer nofollow">
                          {SOCIAL_NETWORK_LABELS[n]}
                        </a>
                      ))}
                    </p>
                  )}
                </div>
              )}
            </div>
            {withForm && (
              <div className="min-w-0 flex-[1_1_24rem] rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6">
                <ContactForm site={site} />
              </div>
            )}
          </div>
        </section>
      )}

      <footer className="border-t px-4 py-6 text-center text-sm text-muted-foreground">
        © {new Date().getFullYear()} {site.name}
      </footer>
    </div>
  );
}

/** La dirección de la organización: su sitio si lo publicó; si no, el ingreso. */
export function PublicSitePage() {
  const site = usePublicSite();
  if (site.isPending) return <FullPageMessage title="Cargando…" />;
  if (site.error) return <FullPageMessage title="No pudimos cargar la página" description={site.error.message} />;
  if (!site.data) return <Navigate to="/ingresar" replace />;
  return <SiteView site={site.data} />;
}
