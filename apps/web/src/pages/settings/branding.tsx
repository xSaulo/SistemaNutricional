import { type BrandingInput, brandingInputSchema, LOGO_MAX_BYTES, LOGO_MIME_TYPES, type PublicBranding } from '@sn/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { OrganizationLogo } from '@/features/organization/organization';
import { api, fieldErrorsOf } from '@/lib/api';
import { contrastRatio } from '@/lib/branding';
import { zodFieldErrors } from '@/lib/zod-errors';

type Colors = 'primaryColor' | 'secondaryColor' | 'accentColor';
const COLORS: Array<[Colors, string, string]> = [
  ['primaryColor', 'Color principal', 'Botones, enlaces y encabezados.'],
  ['secondaryColor', 'Color secundario', 'Fondos de botones secundarios.'],
  ['accentColor', 'Color de acento', 'Avisos y detalles.'],
];

/** Logo, colores, nombre visible y fuente de la organización. */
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
    setV({ displayName: b.displayName ?? '', primaryColor: b.primaryColor ?? '', secondaryColor: b.secondaryColor ?? '', accentColor: b.accentColor ?? '', fontFamily: b.fontFamily ?? '' });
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
    },
    onError: (err) => setErrors(fieldErrorsOf(err)),
  });
  const upload = useMutation({ mutationFn: (file: File) => api<PublicBranding>('/branding/logo', { method: 'PUT', raw: file }), onSuccess: onSaved });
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

  if (branding.isPending) return <p className="text-muted-foreground">Cargando…</p>;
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
          <CardTitle>Colores y nombre</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" noValidate onSubmit={submit}>
            {saved && <Alert tone="info">Guardamos la marca. Ya se ve en toda la plataforma.</Alert>}
            {save.error && !Object.keys(fieldErrorsOf(save.error)).length && <Alert>{save.error.message}</Alert>}
            <FormField id="displayName" label="Nombre visible" error={errors.displayName}>
              <Input id="displayName" value={v.displayName ?? ''} onChange={(e) => setV({ ...v, displayName: e.target.value })} />
            </FormField>
            {COLORS.map(([key, label, hint]) => {
              const value = v[key] ?? '';
              const valid = /^#[0-9a-fA-F]{6}$/.test(value);
              const lowContrast = key === 'primaryColor' && valid && contrastRatio(value, '#ffffff') < 3 && contrastRatio(value, '#0f172a') < 3;
              return (
                <FormField key={key} id={key} label={label} error={errors[key]}>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      aria-label={`${label}: elegir`}
                      className="h-11 w-14 cursor-pointer rounded-md border border-input bg-card"
                      value={valid ? value : '#ffffff'}
                      onChange={(e) => setV({ ...v, [key]: e.target.value })}
                    />
                    <Input id={key} placeholder="Por defecto" value={value} onChange={(e) => setV({ ...v, [key]: e.target.value })} />
                  </div>
                  <p className="text-xs text-muted-foreground">{lowContrast ? 'Con este color el texto de los botones puede costar leerse.' : hint}</p>
                </FormField>
              );
            })}
            <FormField id="fontFamily" label="Fuente (opcional)" error={errors.fontFamily}>
              <Input id="fontFamily" placeholder="Por defecto la del sistema" value={v.fontFamily ?? ''} onChange={(e) => setV({ ...v, fontFamily: e.target.value })} />
              <p className="text-xs text-muted-foreground">Debe estar instalada en el dispositivo; si no, se usa la del sistema.</p>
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
