import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useCurrentSession } from '@/features/auth/require-session';

/** Inicio del portal del cliente. */
export function PortalHomePage() {
  const session = useCurrentSession();
  const today = new Intl.DateTimeFormat('es-CR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm capitalize text-muted-foreground">{today}</p>
        <h1 className="text-2xl font-semibold">Hola, {session.user.firstName}</h1>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Tu día</CardTitle>
          <CardDescription>Aquí vas a marcar tus comidas, el agua y los suplementos de hoy. Lo activamos muy pronto.</CardDescription>
        </CardHeader>
      </Card>
    </div>
  );
}
