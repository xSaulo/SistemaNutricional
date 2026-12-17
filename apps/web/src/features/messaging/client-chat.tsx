import { Alert } from '@/components/ui/alert';
import { useClient } from '@/features/clients/queries';
import { ChatThread } from './chat-thread';

/** El chat con un cliente desde el equipo: dice por qué no se puede escribir, si es el caso. */
export function ClientChat({ clientId, className }: { clientId: string; className?: string }) {
  const client = useClient(clientId);
  if (client.isPending) return <p className="text-muted-foreground">Cargando…</p>;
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
      emptyText={`Todavía no hay mensajes con ${c.firstName}.`}
      disabledReason={disabledReason}
    />
  );
}
