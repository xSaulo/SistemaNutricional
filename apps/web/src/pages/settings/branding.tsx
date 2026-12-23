import { type BrandingInput, brandingInputSchema, LOGO_MAX_BYTES, LOGO_MIME_TYPES, type PublicBranding } from '@sn/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { FormField } from '@/components/form-field';
import { celebrate } from '@/components/form/celebrate';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { OrganizationLogo } from '@/features/organization/organization';
import { api, fieldErrorsOf } from '@/lib/api';
import { zodFieldErrors } from '@/lib/zod-errors';
import { Loading } from '@/components/loading';

/** Logo y nombre visible de la organización. Los colores y las letras son los del sistema (D137). */
export function BrandingSettingsPage() {
  const qc = useQueryClient();
  const branding = useQuery({ queryKey: ['branding'], queryFn: () => api<PublicBranding>('/branding') });
  const [v, setV] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!branding.data) return;
    const b = branding.data;
    setV({ displayName: b.displayName ?? '' });
  }, [branding.data]);

  const onSaved = (b: PublicBranding) => {
    qc.setQueryData(['branding'], b);
    // Vuelve a cargar la organización pública para aplicar la marca en toda la app.
    qc.invalidateQueries({ queryKey: ['public-organization'] });
  };
  const save = useMutation({
    mutationFn: (input: BrandingInput) => api<PublicBranding>('/branding', { method: 'PUT', body: input }),
    onSuccess: (b) => {
      onSaved(b);
      setSaved(true);
      celebrate({ title: 'Nombre guardado', description: 'Ya se ve en toda la plataforma.' });
    },
    onError: (err) => setErrors(fieldErrorsOf(err)),
  });
  const upload = useMutation({
    mutationFn: (file: File) => api<PublicBranding>('/branding/logo', { method: 'PUT', raw: file }),
    onSuccess: (b) => {
      onSaved(b);
      celebrate({ title: 'Logo listo', description: 'Ya se ve en el menú, el portal y el sitio.' });
    },
  });
  const removeLogo = useMutation({ mutationFn: () => api<PublicBranding>('/branding/logo', { method: 'DELETE' }), onSuccess: onSaved });
  const [fileError, setFileError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaved(false);
    const payload = Object.fromEntries(Object.entries(v).map(([k, val]) => [k, val.trim() === '' ? null : val.trim()]));
    const parsed = brandingInputSchema.safeParse(payload);
    if (!parsed.success) return setErrors(zodFieldErrors(parsed.error));
    setErrors({});
    save.mutate(parsed.data);
  }

  function pickFile(file: File | undefined) {
    setFileError(null);
    if (!file) return;
    if (!(LOGO_MIME_TYPES as readonly string[]).includes(file.type)) return setFileError('Usá una imagen PNG, JPG o WebP.');
    if (file.size > LOGO_MAX_BYTES) return setFileError('La imagen pesa más de 1 MB.');
    upload.mutate(file);
  }

  if (branding.isPending) return <Loading />;
  if (branding.error) return <Alert>{branding.error.message}</Alert>;
  const logoError = fileError ?? upload.error?.message ?? removeLogo.error?.message;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Logo</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-4">
            <OrganizationLogo className="size-20" />
            <p className="text-sm text-muted-foreground">PNG, JPG o WebP de hasta 1 MB. Se ve mejor cuadrado y con fondo transparente.</p>
          </div>
          {logoError && <Alert>{logoError}</Alert>}
          <input ref={fileRef} type="file" accept={LOGO_MIME_TYPES.join(',')} className="hidden" onChange={(e) => pickFile(e.target.files?.[0])} />
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={upload.isPending} onClick={() => fileRef.current?.click()}>
              {upload.isPending ? 'Subiendo…' : 'Subir logo'}
            </Button>
            {branding.data.logoUrl && (
              <Button variant="ghost" disabled={removeLogo.isPending} onClick={() => removeLogo.mutate()}>
                Quitar logo
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Nombre</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" noValidate onSubmit={submit}>
            {saved && <Alert tone="info">Guardamos el nombre. Ya se ve en toda la plataforma.</Alert>}
            {save.error && !Object.keys(fieldErrorsOf(save.error)).length && <Alert>{save.error.message}</Alert>}
            <FormField id="displayName" label="Nombre visible" error={errors.displayName}>
              <Input id="displayName" placeholder="El de la organización" value={v.displayName ?? ''} onChange={(e) => setV({ ...v, displayName: e.target.value })} />
              <p className="text-xs text-muted-foreground">Se ve en el menú, en el portal de tus clientes y en el sitio público.</p>
            </FormField>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Guardando…' : 'Guardar'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
