import { ChatThread } from '@/features/messaging/chat-thread';

/** Mensajes: el chat del cliente con su equipo. */
export function PortalMessagesPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight">Mensajes</h1>
        <p className="text-sm text-muted-foreground">Escribile a tu equipo tus dudas o comentarios. Te contestan aquí mismo.</p>
      </div>
      <ChatThread owner={{ kind: 'portal' }} emptyText="Todavía no hay mensajes. Escribí el primero." />
      <p className="text-xs text-muted-foreground">Si es una emergencia, no esperés la respuesta: llamá al 9-1-1.</p>
    </div>
  );
}
