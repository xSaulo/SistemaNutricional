import { CONSENT_KINDS, type ConsentKind } from '@sn/shared';
import { Link } from 'react-router';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAppointmentRequests, useServices } from '@/features/appointments/queries';
import { useCan } from '@/features/auth/permissions';
import { useCurrentSession } from '@/features/auth/require-session';
import { useUnreadMessages } from '@/features/messaging/queries';
import { useDataRequestCount } from '@/features/privacy/queries';
import { useQuestionnaireReviews } from '@/features/questionnaires/queries';
import { useConsentDocuments } from '@/features/records/queries';
import { useNewLeadCount, useSiteSettings } from '@/features/site/queries';

interface Pending {
  key: string;
  text: string;
  to: string;
}

interface Step {
  key: string;
  title: string;
  description: string;
  to: string;
  done: boolean;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** Inicio del panel: lo que espera a la persona y, para el dueño, los pasos para dejar la organización lista. */
export function DashboardPage() {
  const session = useCurrentSession();
  const can = useCan();
  const pending = usePending(can);
  const steps = useSetupSteps(can);
  const open = steps.filter((s) => !s.done);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Hola, {session.user.firstName}</h1>
        <p className="text-muted-foreground">
          {pending.loading ? 'Revisando lo pendiente…' : pending.items.length ? 'Esto te espera hoy.' : 'No hay nada pendiente por ahora.'}
        </p>
      </div>

      {pending.items.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Por atender</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {pending.items.map((p) => (
                <li key={p.key}>
                  <Link to={p.to} className="flex items-center justify-between gap-3 py-2 text-sm hover:text-primary">
                    <span>{p.text}</span>
                    <span aria-hidden="true">→</span>
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {steps.length > 0 && open.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Primeros pasos</CardTitle>
            <CardDescription>
              Llevás {steps.length - open.length} de {steps.length}. Con esto listo, el equipo puede trabajar con los clientes sin trabas.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-3">
              {steps.map((s) => (
                <li key={s.key} className="flex gap-3 text-sm">
                  <span aria-hidden="true" className={s.done ? 'text-primary' : 'text-muted-foreground'}>
                    {s.done ? '✓' : '○'}
                  </span>
                  <div>
                    {s.done ? (
                      <p className="text-muted-foreground">
                        {s.title} <span className="sr-only">(listo)</span>
                      </p>
                    ) : (
                      <>
                        <Link to={s.to} className="font-medium text-primary hover:underline">
                          {s.title}
                        </Link>
                        <p className="text-muted-foreground">{s.description}</p>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

/** Contadores de lo que espera respuesta, cada uno solo con el permiso de verlo. */
function usePending(can: (p: Parameters<ReturnType<typeof useCan>>[0]) => boolean) {
  const messages = useUnreadMessages(false, can('messages.manage'));
  const appointments = useAppointmentRequests(can('appointments.manage'));
  const reviews = useQuestionnaireReviews(can('questionnaires.read'));
  const leads = useNewLeadCount(can('leads.manage'));
  const requests = useDataRequestCount(can('privacy.manage'));

  const items: Pending[] = [];
  if (messages.data) items.push({ key: 'messages', text: plural(messages.data, 'chat con mensajes sin leer', 'chats con mensajes sin leer'), to: '/app/mensajes' });
  const appts = appointments.data?.length ?? 0;
  if (appts) items.push({ key: 'appointments', text: plural(appts, 'solicitud de cita por confirmar', 'solicitudes de cita por confirmar'), to: '/app/agenda' });
  const firstPage = reviews.data?.pages[0];
  if (firstPage?.items.length) {
    const n = firstPage.items.length;
    const text = firstPage.nextCursor ? `Más de ${n} cuestionarios por revisar` : plural(n, 'cuestionario por revisar', 'cuestionarios por revisar');
    items.push({ key: 'reviews', text, to: '/app/cuestionarios' });
  }
  if (leads.data) items.push({ key: 'leads', text: plural(leads.data, 'persona interesada desde el sitio', 'personas interesadas desde el sitio'), to: '/app/interesados' });
  if (requests.data?.open) {
    const overdue = requests.data.overdue ? `, ${requests.data.overdue} con el plazo vencido` : '';
    items.push({ key: 'requests', text: `${plural(requests.data.open, 'solicitud sobre datos abierta', 'solicitudes sobre datos abiertas')}${overdue}`, to: '/app/solicitudes' });
  }
  const loading = [messages, appointments, reviews, leads, requests].some((q) => q.isLoading);
  return { items, loading };
}

/** Lo que el dueño deja listo una vez: consentimientos, servicios y sitio. Solo cuenta lo que su rol puede configurar. */
function useSetupSteps(can: (p: Parameters<ReturnType<typeof useCan>>[0]) => boolean): Step[] {
  const manage = can('organization.manage');
  const consentsOn = manage && can('consents.manage');
  const servicesOn = manage && can('appointments.manage');
  const docs = useConsentDocuments(consentsOn);
  const services = useServices(servicesOn);
  const site = useSiteSettings(manage);

  const steps: Step[] = [];
  if (consentsOn && docs.data) {
    const published = new Set(docs.data.filter((d) => d.publishedAt && !d.isPlatformTemplate).map((d) => d.kind));
    const missing = (Object.keys(CONSENT_KINDS) as ConsentKind[]).filter((k) => !published.has(k)).length;
    steps.push({
      key: 'consents',
      title: 'Publicar los textos de consentimiento',
      description: missing
        ? `Faltan ${missing} de ${Object.keys(CONSENT_KINDS).length}. Sin ellos no se pueden registrar los consentimientos del expediente, las fotos ni el apoyo con IA.`
        : '',
      to: '/app/configuracion/consentimientos',
      done: missing === 0,
    });
  }
  if (servicesOn && services.data) {
    steps.push({
      key: 'services',
      title: 'Crear los servicios para las citas',
      description: 'Con los servicios y el horario de cada profesional, los clientes pueden pedir citas desde el portal.',
      to: '/app/configuracion/servicios',
      done: services.data.length > 0,
    });
  }
  if (manage && site.data) {
    steps.push({
      key: 'site',
      title: 'Publicar el sitio de la organización',
      description: 'Una página con tus servicios y un formulario para que nuevas personas te escriban.',
      to: '/app/configuracion/sitio',
      done: !!site.data.publishedAt,
    });
  }
  return steps;
}
