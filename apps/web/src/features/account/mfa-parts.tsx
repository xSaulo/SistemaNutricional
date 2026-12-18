import { mfaCodeSchema, type MfaEnrollment } from '@sn/shared';
import { useEffect, useState } from 'react';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/** El código QR se arma en el navegador; la librería se carga solo cuando hace falta. */
export function MfaQr({ url }: { url: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void import('qrcode').then((qr) =>
      qr.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }).then((svg) => {
        if (alive) setSrc(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`);
      }),
    );
    return () => {
      alive = false;
    };
  }, [url]);
  return (
    <div className="flex size-48 items-center justify-center rounded-md border bg-white p-2">
      {src ? <img src={src} alt="Código QR para la app autenticadora" className="size-full" /> : <span className="text-sm text-muted-foreground">Cargando…</span>}
    </div>
  );
}

/** La clave en grupos de 4 para copiarla a mano. */
function groupSecret(secret: string) {
  return secret.replace(/(.{4})/g, '$1 ').trim();
}

/** Paso de configurar: QR, clave y el primer código. */
export function MfaEnrollForm({
  enrollment,
  pending,
  error,
  onConfirm,
}: {
  enrollment: MfaEnrollment;
  pending: boolean;
  error?: string | null;
  onConfirm: (code: string) => void;
}) {
  return (
    <div className="space-y-4">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>Abrí una app autenticadora en tu teléfono (Google Authenticator, Microsoft Authenticator, 1Password u otra).</li>
        <li>Escaneá el código QR, o escribí la clave a mano.</li>
        <li>Escribí el código de 6 números que muestra la app.</li>
      </ol>
      <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
        <MfaQr url={enrollment.otpauthUrl} />
        <div className="min-w-0 space-y-1 text-sm">
          <p className="text-muted-foreground">Clave para escribir a mano:</p>
          <p className="break-all font-mono">{groupSecret(enrollment.secret)}</p>
          <a href={enrollment.otpauthUrl} className="text-primary hover:underline">
            Abrir en la app de este dispositivo
          </a>
        </div>
      </div>
      <MfaCodeForm submitLabel="Activar" pending={pending} error={error} onSubmit={onConfirm} appOnly />
    </div>
  );
}

/** Campo del código: 6 números de la app o, si se permite, uno de recuperación. */
export function MfaCodeForm({
  submitLabel,
  pending,
  error,
  onSubmit,
  appOnly = false,
  autoFocus = true,
  idPrefix = 'mfa',
}: {
  submitLabel: string;
  pending: boolean;
  error?: string | null;
  onSubmit: (code: string) => void;
  appOnly?: boolean;
  autoFocus?: boolean;
  idPrefix?: string;
}) {
  const [code, setCode] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const id = `${idPrefix}-code`;
  return (
    <form
      className="space-y-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = mfaCodeSchema.safeParse(code);
        if (!parsed.success) return setFieldError(parsed.error.issues[0]?.message ?? 'Revisá el código.');
        setFieldError(null);
        onSubmit(parsed.data);
      }}
    >
      {error && <Alert>{error}</Alert>}
      <FormField id={id} label={appOnly ? 'Código de la app' : 'Código'} error={fieldError ?? undefined}>
        <Input
          id={id}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoComplete="one-time-code"
          inputMode={appOnly ? 'numeric' : 'text'}
          autoFocus={autoFocus}
          aria-invalid={!!fieldError}
          placeholder={appOnly ? '123456' : '123456 o xxxxx-xxxxx'}
        />
      </FormField>
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? 'Revisando…' : submitLabel}
      </Button>
    </form>
  );
}

/** Los códigos de recuperación se muestran una sola vez. */
export function RecoveryCodes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);
  const text = codes.join('\n');
  const download = () => {
    const url = URL.createObjectURL(new Blob([`Códigos de recuperación\n\n${text}\n`], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'codigos-de-recuperacion.txt';
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="space-y-3">
      <Alert tone="warning">
        Guardá estos códigos en un lugar seguro. Cada uno sirve una vez para ingresar si no tenés el teléfono. No se vuelven a mostrar.
      </Alert>
      <ul className="grid grid-cols-2 gap-2 rounded-md border bg-muted p-3 font-mono text-sm">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            void navigator.clipboard.writeText(text).then(() => {
              setCopied(true);
            })
          }
        >
          {copied ? 'Copiados' : 'Copiar'}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={download}>
          Descargar
        </Button>
      </div>
    </div>
  );
}
