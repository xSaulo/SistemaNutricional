import { leadInputSchema, type PublicSite, SOCIAL_NETWORK_LABELS, SOCIAL_NETWORKS } from '@sn/shared';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router';
import { FormField } from '@/components/form-field';
import { FullPageMessage } from '@/components/full-page-message';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { OrganizationLogo } from '@/features/organization/organization';
import { usePublicSite, useSendLead } from '@/features/site/queries';
import { fieldErrorsOf } from '@/lib/api';
import { formatNumber } from '@/lib/format';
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
  return `${s.currency ?? ''} ${formatNumber(Number(s.price), 0)}`.trim();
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
      <Button type="submit" disabled={send.isPending}>
        Enviar
      </Button>
    </form>
  );
}

function SiteView({ site }: { site: PublicSite }) {
  useSeo(site);
  const links = SOCIAL_NETWORKS.filter((n) => site.socialLinks[n]);
  const hasContact = site.contactEmail || site.contactPhone || site.whatsapp || site.address || links.length > 0;

  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-16 max-w-4xl items-center gap-3 px-4">
          <OrganizationLogo className="size-9" />
          <p className="min-w-0 flex-1 truncate font-semibold">{site.name}</p>
          <Link to="/ingresar" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            Ingresar
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-4xl space-y-10 px-4 py-10">
        <section className="space-y-4">
          {site.headline && <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{site.headline}</h1>}
          {paragraphs(site.about).map((p, i) => (
            <p key={i} className="whitespace-pre-line text-muted-foreground">
              {p}
            </p>
          ))}
          {site.sections.includes('contact_form') && (
            <a href="#contacto" className={buttonVariants({})}>
              Quiero que me contacten
            </a>
          )}
        </section>

        {site.sections.includes('services') && site.services.length > 0 && (
          <section className="space-y-3" aria-labelledby="servicios">
            <h2 id="servicios" className="text-xl font-semibold">
              Servicios
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {site.services.map((s) => (
                <Card key={s.id}>
                  <CardHeader>
                    <CardTitle>{s.name}</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-1 text-sm">
                    {s.description && <p className="whitespace-pre-line text-muted-foreground">{s.description}</p>}
                    <p>{[s.durationMin ? `${s.durationMin} min` : null, price(s)].filter(Boolean).join(' · ')}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>
        )}

        <div className="grid gap-6 md:grid-cols-[1fr_1.4fr]">
          {hasContact && (
            <section className="space-y-2 text-sm" aria-labelledby="donde">
              <h2 id="donde" className="text-xl font-semibold">
                Dónde encontrarnos
              </h2>
              {site.address && <p className="whitespace-pre-line">{site.address}</p>}
              {site.contactPhone && (
                <p>
                  <a className="underline-offset-2 hover:underline" href={`tel:${site.contactPhone.replace(/[^\d+]/g, '')}`}>
                    {site.contactPhone}
                  </a>
                </p>
              )}
              {site.whatsapp && (
                <p>
                  <a className="underline-offset-2 hover:underline" href={whatsappUrl(site.whatsapp)} target="_blank" rel="noopener noreferrer">
                    WhatsApp {site.whatsapp}
                  </a>
                </p>
              )}
              {site.contactEmail && (
                <p>
                  <a className="underline-offset-2 hover:underline" href={`mailto:${site.contactEmail}`}>
                    {site.contactEmail}
                  </a>
                </p>
              )}
              {links.length > 0 && (
                <p className="flex flex-wrap gap-3">
                  {links.map((n) => (
                    <a key={n} className="underline-offset-2 hover:underline" href={site.socialLinks[n]} target="_blank" rel="noopener noreferrer nofollow">
                      {SOCIAL_NETWORK_LABELS[n]}
                    </a>
                  ))}
                </p>
              )}
            </section>
          )}
          {site.sections.includes('contact_form') && (
            <section id="contacto" className="space-y-3" aria-labelledby="contacto-titulo">
              <h2 id="contacto-titulo" className="text-xl font-semibold">
                Dejanos tus datos
              </h2>
              <ContactForm site={site} />
            </section>
          )}
        </div>
      </main>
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
