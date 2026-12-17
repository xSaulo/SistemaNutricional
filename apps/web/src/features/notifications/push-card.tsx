import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { needsInstallForPush, pushSupported } from '@/lib/push';
import { useDevicePush, usePushConfig, useTogglePush } from './queries';

/** Activar o quitar los avisos push en este dispositivo. */
export function PushCard() {
  const config = usePushConfig();
  const device = useDevicePush();
  const toggle = useTogglePush();
  const supported = pushSupported();
  const on = device.data === true;

  let body;
  if (config.data && !config.data.enabled) {
    body = <p className="text-sm text-muted-foreground">El push todavía no está configurado en el servidor. Los avisos llegan por correo y quedan aquí.</p>;
  } else if (needsInstallForPush()) {
    body = (
      <p className="text-sm text-muted-foreground">
        En iPhone, primero agregá esta página a la pantalla de inicio (botón Compartir → «Agregar a inicio») y abrila desde ahí. Después volvé aquí para activar los
        avisos.
      </p>
    );
  } else if (!supported) {
    body = <p className="text-sm text-muted-foreground">Este navegador no recibe avisos push. Te llegan por correo y quedan aquí.</p>;
  } else {
    body = (
      <div className="space-y-3">
        <p className="text-sm">{on ? 'Este dispositivo recibe los avisos.' : 'Este dispositivo no recibe avisos todavía.'}</p>
        <Button
          variant={on ? 'outline' : 'default'}
          disabled={toggle.isPending || device.isLoading || config.isLoading}
          onClick={() => toggle.mutate({ on: !on, publicKey: config.data?.publicKey ?? null })}
        >
          {on ? 'Quitar de este dispositivo' : 'Activar en este dispositivo'}
        </Button>
        {toggle.error && <Alert>{toggle.error.message}</Alert>}
      </div>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Avisos en el teléfono</CardTitle>
        <CardDescription>Se activan en cada dispositivo por separado.</CardDescription>
      </CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  );
}
