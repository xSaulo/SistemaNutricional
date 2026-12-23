import { SITE_RULES, SITE_SECTION_LABELS, SITE_SECTIONS, sentence, type SiteSection, siteInputSchema, type SiteSettings, SOCIAL_NETWORK_LABELS, SOCIAL_NETWORKS, type SocialNetwork } from '@sn/shared';
import { type FormEvent, useState } from 'react';
import { celebrate } from '@/components/form/celebrate';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useSaveSite, useSiteSettings } from '@/features/site/queries';
import { fieldErrorsOf } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { Loading } from '@/components/loading';

function SiteForm({ site }: { site: SiteSettings }) {
  const save = useSaveSite();
  const [text, setText] = useState({
    headline: site.headline ?? '',
    about: site.about ?? '',
    contactEmail: site.contactEmail ?? '',
    contactPhone: site.contactPhone ?? '',
    whatsapp: site.whatsapp ?? '',
    address: site.address ?? '',
    seoTitle: site.seoTitle ?? '',
    seoDescription: site.seoDescription ?? '',
  });
  const [links, setLinks] = useState<Record<SocialNetwork, string>>(
    Object.fromEntries(SOCIAL_NETWORKS.map((n) => [n, site.socialLinks[n] ?? ''])) as Record<SocialNetwork, string>,
  );
  const [sections, setSections] = useState<SiteSection[]>(site.sections);
  const [local, setLocal] = useState<Record<string, string>>({});
  const errors = { ...fieldErrorsOf(save.error), ...local };
  const set = (k: keyof typeof text) => (e: { target: { value: string } }) => setText((t) => ({ ...t, [k]: e.target.value }));

  function submit(isPublished: boolean) {
    const parsed = siteInputSchema.safeParse({ ...text, socialLinks: links, sections, isPublished });
    if (!parsed.success) return setLocal(zodFieldErrors(parsed.error));
    setLocal({});
    save.mutate(
      { ...text, socialLinks: links, sections, isPublished },
      { onSuccess: () => celebrate(isPublished ? { title: 'Sitio guardado', description: 'Ya se ve con los cambios.' } : { title: 'Sitio guardado', description: 'Sigue sin publicar.' }) },
    );
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit(site.isPublished);
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            Página de presentación
            <Badge tone={site.isPublished ? 'primary' : 'neutral'}>{site.isPublished ? 'Publicada' : 'Sin publicar'}</Badge>
          </CardTitle>
          <CardDescription>
            {site.isPublished ? (
              <>
                Se ve en{' '}
                <a className="underline underline-offset-2" href={site.url} target="_blank" rel="noopener noreferrer">
                  {site.url}
                </a>
                {site.publishedAt ? sentence(` desde el ${formatDateTime(site.publishedAt)}`) : '.'}
              </>
            ) : (
              'Mientras no la publiqués, la dirección de la organización lleva directo al ingreso.'
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <FormField id="site-headline" label="Titular" error={errors.headline}>
            <Input id="site-headline" maxLength={SITE_RULES.headlineMax} placeholder="Nutrición y entrenamiento en Heredia" value={text.headline} onChange={set('headline')} />
          </FormField>
          <FormField id="site-about" label="Quiénes somos" error={errors.about}>
            <Textarea id="site-about" rows={6} maxLength={SITE_RULES.aboutMax} value={text.about} onChange={set('about')} />
          </FormField>
          <p className="text-xs text-muted-foreground">Dejá una línea en blanco entre párrafos. El logo y los colores son los de «Marca».</p>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Secciones</legend>
            {SITE_SECTIONS.map((s) => (
              <div key={s} className="flex items-center gap-2">
                <input
                  id={`site-section-${s}`}
                  type="checkbox"
                  className="size-4"
                  checked={sections.includes(s)}
                  onChange={(e) => setSections((cur) => (e.target.checked ? [...cur, s] : cur.filter((x) => x !== s)))}
                />
                <Label htmlFor={`site-section-${s}`} className="font-normal">
                  {SITE_SECTION_LABELS[s]}
                  {s === 'services' ? ' (los servicios visibles de «Servicios»)' : ' (las solicitudes llegan a «Interesados»)'}
                </Label>
              </div>
            ))}
          </fieldset>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Contacto y redes</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField id="site-email" label="Correo" error={errors.contactEmail}>
              <Input id="site-email" type="email" value={text.contactEmail} onChange={set('contactEmail')} />
            </FormField>
            <FormField id="site-phone" label="Teléfono" error={errors.contactPhone}>
              <Input id="site-phone" type="tel" maxLength={40} value={text.contactPhone} onChange={set('contactPhone')} />
            </FormField>
            <FormField id="site-whatsapp" label="WhatsApp" error={errors.whatsapp}>
              <Input id="site-whatsapp" type="tel" maxLength={40} placeholder="+506 8888 0000" value={text.whatsapp} onChange={set('whatsapp')} />
            </FormField>
          </div>
          <FormField id="site-address" label="Dirección" error={errors.address}>
            <Textarea id="site-address" rows={2} maxLength={300} value={text.address} onChange={set('address')} />
          </FormField>
          <div className="grid gap-3 sm:grid-cols-2">
            {SOCIAL_NETWORKS.map((n) => (
              <FormField key={n} id={`site-${n}`} label={SOCIAL_NETWORK_LABELS[n]} error={errors[`socialLinks.${n}`]}>
                <Input id={`site-${n}`} type="url" placeholder="https://" value={links[n]} onChange={(e) => setLinks((l) => ({ ...l, [n]: e.target.value }))} />
              </FormField>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Buscadores</CardTitle>
          <CardDescription>Lo que muestra la pestaña del navegador y, si lo leen, Google y las redes al compartir el enlace.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <FormField id="site-seo-title" label="Título" error={errors.seoTitle}>
            <Input id="site-seo-title" maxLength={SITE_RULES.seoTitleMax} placeholder="Si lo dejás vacío, el nombre de la organización" value={text.seoTitle} onChange={set('seoTitle')} />
          </FormField>
          <FormField id="site-seo-description" label="Descripción" error={errors.seoDescription}>
            <Textarea id="site-seo-description" rows={2} maxLength={SITE_RULES.seoDescriptionMax} value={text.seoDescription} onChange={set('seoDescription')} />
          </FormField>
        </CardContent>
      </Card>

      {save.error && !Object.keys(fieldErrorsOf(save.error)).length && <Alert>{save.error.message}</Alert>}
      {Object.keys(local).length > 0 && <Alert>Revisá los campos marcados.</Alert>}
      {save.isSuccess && <Alert tone="info">Guardado.</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>
          Guardar
        </Button>
        {site.isPublished ? (
          <Button type="button" variant="outline" disabled={save.isPending} onClick={() => submit(false)}>
            Despublicar
          </Button>
        ) : (
          <Button type="button" variant="outline" disabled={save.isPending} onClick={() => submit(true)}>
            Guardar y publicar
          </Button>
        )}
      </div>
    </form>
  );
}

/** Página pública de la organización: presentación, servicios, contacto y formulario. */
export function SiteSettingsPage() {
  const site = useSiteSettings();
  if (site.isPending) return <Loading />;
  if (site.error) return <Alert>{site.error.message}</Alert>;
  return <SiteForm key={site.data.updatedAt ?? 'nuevo'} site={site.data} />;
}
