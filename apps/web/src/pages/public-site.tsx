import { formatMoney, leadInputSchema, type PublicSite, SOCIAL_NETWORK_LABELS, SOCIAL_NETWORKS } from '@sn/shared';
import { Activity, Dumbbell, Salad } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router';
import { FormField } from '@/components/form-field';
import { FullPageMessage } from '@/components/full-page-message';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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
    send.mutate({ ...form, consentContact: true });
  }

  if (send.isSuccess) {
    return <Alert tone="info">Gracias. Recibimos tus datos y te vamos a contactar pronto.</Alert>;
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
  { Icon: Dumbbell, box: 'bg-accent-soft text-accent-soft-foreground' },
  { Icon: Activity, box: 'bg-accent text-accent-foreground' },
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
  const linkClass = 'font-semibold text-primary-foreground underline-offset-2 hover:underline';

  return (
    <div className="min-h-dvh bg-background">
      <section className="bg-ink px-4 pb-16 pt-5 text-ink-foreground sm:px-6 sm:pb-20">
        <div className="mx-auto flex max-w-6xl flex-col gap-12 sm:gap-14">
          <header className="flex flex-wrap items-center gap-4">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <OrganizationLogo className="size-10" />
              <p className="truncate font-display text-xl font-extrabold">{site.name}</p>
            </div>
            <nav aria-label="Secciones" className="hidden gap-6 text-sm text-ink-muted md:flex">
              {services.length > 0 && (
                <a href="#servicios" className="hover:text-ink-foreground">
                  Servicios
                </a>
              )}
              <a href="#como" className="hover:text-ink-foreground">
                Cómo funciona
              </a>
              {(withForm || hasContact) && (
                <a href="#contacto" className="hover:text-ink-foreground">
                  Contacto
                </a>
              )}
            </nav>
            <Link to="/ingresar" className="inline-flex h-11 items-center rounded-xl bg-ink-3 px-4 text-sm font-semibold text-ink-foreground hover:bg-ink-2">
              Ingresar
            </Link>
          </header>
          <div className="flex flex-wrap items-center gap-10 lg:gap-12">
            <div className="flex min-w-0 flex-[1_1_28rem] flex-col gap-6">
              <span className="self-start rounded-full bg-accent px-3.5 py-1.5 text-xs font-bold text-accent-foreground">Nutrición y entrenamiento</span>
              <h1 className="font-display text-4xl font-extrabold leading-none tracking-tight text-balance sm:text-6xl lg:text-7xl">{site.headline || site.name}</h1>
              {lead && <p className="max-w-xl whitespace-pre-line text-lg leading-relaxed text-ink-muted">{lead}</p>}
              <div className="flex flex-wrap gap-3">
                {withForm && (
                  <a href="#contacto" className="inline-flex h-13 items-center rounded-2xl bg-accent px-6 font-bold text-accent-foreground hover:brightness-95">
                    Pedir mi primera cita
                  </a>
                )}
                {services.length > 0 && (
                  <a href="#servicios" className="inline-flex h-13 items-center rounded-2xl bg-ink-3 px-6 font-semibold text-ink-foreground hover:bg-ink-2">
                    Ver servicios
                  </a>
                )}
              </div>
            </div>
            <div className="flex w-full max-w-md flex-[1_1_20rem] flex-col gap-3" aria-hidden>
              <div className="flex items-center gap-4 rounded-[1.75rem] bg-primary p-6 text-primary-foreground">
                <div className="grid size-24 flex-none place-items-center rounded-full" style={{ background: 'conic-gradient(var(--accent) 0 75%, var(--primary-hover) 75% 100%)' }}>
                  <div className="grid size-[4.5rem] place-items-center rounded-full bg-primary font-display text-2xl font-extrabold">75%</div>
                </div>
                <div className="space-y-1">
                  <p className="text-lg font-bold">Tu día, en tu teléfono</p>
                  <p className="text-sm text-primary-foreground/85">Marcás comidas, agua y entrenos en segundos.</p>
                </div>
              </div>
              <div className="flex gap-3">
                <div className="flex-1 space-y-1 rounded-3xl bg-ink-2 p-4">
                  <p className="font-bold">Cada semana</p>
                  <p className="text-sm text-ink-muted">Un cuestionario corto y ajustes a tu plan</p>
                </div>
                <div className="flex-1 space-y-1 rounded-3xl bg-attention p-4 text-attention-foreground">
                  <p className="font-bold">Chat directo</p>
                  <p className="text-sm">Con tu nutricionista o entrenador</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {more.length > 0 && (
        <section className="px-4 pt-16 sm:px-6" aria-labelledby="nosotros">
          <div className="mx-auto max-w-3xl space-y-4">
            <h2 id="nosotros" className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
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
            <h2 id="servicios-titulo" className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
              Servicios
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {services.map((s, i) => {
                const { Icon, box } = SERVICE_ICONS[i % SERVICE_ICONS.length]!;
                const dark = i % 3 === 2;
                const meta = [s.durationMin ? `${s.durationMin} min` : null, price(s)].filter(Boolean).join(' · ');
                return (
                  <article key={s.id} className={`flex flex-col gap-3 rounded-3xl border p-6 ${dark ? 'border-ink bg-ink text-ink-foreground' : 'bg-card'}`}>
                    <div className={`grid size-12 place-items-center rounded-xl ${box}`}>
                      <Icon className="size-6" aria-hidden />
                    </div>
                    <h3 className="font-display text-2xl font-extrabold leading-tight">{s.name}</h3>
                    {s.description && <p className={`whitespace-pre-line leading-relaxed ${dark ? 'text-ink-muted' : 'text-muted-foreground'}`}>{s.description}</p>}
                    {meta && <p className={`mt-auto font-bold ${dark ? 'text-accent' : ''}`}>{meta}</p>}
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
              <p className="font-display text-6xl font-extrabold leading-none text-primary" aria-hidden>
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
          <div className="mx-auto flex max-w-6xl flex-wrap gap-8 rounded-[2rem] bg-primary p-6 text-primary-foreground sm:p-10">
            <div className="flex min-w-0 flex-[1_1_18rem] flex-col gap-4">
              <h2 id="contacto-titulo" className="font-display text-4xl font-extrabold leading-tight tracking-tight">
                ¿Empezamos?
              </h2>
              {withForm && <p className="text-lg leading-relaxed text-primary-foreground/85">Contanos qué buscás y te escribimos para coordinar.</p>}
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
              <div className="min-w-0 flex-[1_1_24rem] rounded-3xl bg-card p-5 text-card-foreground sm:p-6">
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
