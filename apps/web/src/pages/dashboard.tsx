import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useCurrentSession } from '@/features/auth/require-session';

const UPCOMING = [
  { title: 'Clientes', description: 'Lista, búsqueda y ficha de cada cliente.' },
  { title: 'Expediente y mediciones', description: 'Historia clínica, mediciones y cálculos automáticos.' },
  { title: 'Planes alimenticios', description: 'Planes por tiempo de comida, con opciones y PDF.' },
  { title: 'Checklist diario', description: 'Lo que el cliente cumple cada día y su adherencia.' },
];

/** Inicio del panel. Los módulos se van activando en las siguientes entregas. */
export function DashboardPage() {
  const session = useCurrentSession();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Hola, {session.user.firstName}</h1>
        <p className="text-muted-foreground">Estos módulos se activan en las próximas entregas.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {UPCOMING.map((m) => (
          <Card key={m.title}>
            <CardHeader>
              <CardTitle>{m.title}</CardTitle>
              <CardDescription>{m.description}</CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>
    </div>
  );
}
