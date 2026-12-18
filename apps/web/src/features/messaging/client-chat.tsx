import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Initials } from '@/components/ui/avatar';
import { Button, buttonVariants } from '@/components/ui/button';
import { useClient } from '@/features/clients/queries';
import { ChatThread } from './chat-thread';
import { Loading } from '@/components/loading';

/** El chat con un cliente desde el equipo: dice por qué no se puede escribir, si es el caso. */
export function ClientChat({ clientId, className, withHeader, onBack, fill }: { clientId: string; className?: string; withHeader?: boolean; onBack?: () => void; fill?: boolean }) {
  const client = useClient(clientId);
  if (client.isPending) return <Loading />;
  if (client.error) return <Alert>{client.error.message}</Alert>;
  const c = client.data;
  const disabledReason = c.archivedAt
    ? 'El cliente está archivado. Restauralo para escribirle.'
    : !c.hasPortalAccess
      ? 'Este cliente todavía no tiene acceso al portal. Invitalo desde el resumen de su ficha para que pueda leer y contestar.'
      : null;
  return (
    <ChatThread
      key={clientId}
      owner={{ kind: 'client', clientId }}
      className={className}
      fill={fill}
      emptyText={`Todavía no hay mensajes con ${c.firstName}.`}
      disabledReason={disabledReason}
      header={
        withHeader && (
          <div className="flex items-center gap-3">
            {onBack && (
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Volver a los chats" onClick={onBack}>
                <ArrowLeft className="size-5" aria-hidden />
              </Button>
            )}
            <Initials name={`${c.firstName} ${c.lastName}`} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-lg font-bold">
                {c.firstName} {c.lastName}
              </p>
              <p className="text-xs text-muted-foreground">{c.hasPortalAccess ? 'Usa el portal' : 'Sin acceso al portal'}</p>
            </div>
            <Link to={`/app/clientes/${clientId}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              Ver ficha
            </Link>
          </div>
        )
      }
    />
  );
}
