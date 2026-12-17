import { z } from 'zod';

/** Chat entre el cliente y su equipo (D106 a D110). */

export const MESSAGE_RULES = {
  /** Largo máximo de un mensaje. */
  maxLength: 4000,
  /** Mensajes por página. */
  pageSize: 30,
  /** Tope del contador de no leídos que se muestra ("99+"). */
  unreadCap: 99,
  /** Cada cuánto busca mensajes nuevos la web con el chat abierto (ms). */
  pollOpenMs: 5_000,
  /** Cada cuánto revisa la web si hay chats sin leer (ms). */
  pollUnreadMs: 60_000,
} as const;

export const messageInputSchema = z.object({
  body: z
    .string({ error: 'Escribí el mensaje.' })
    .trim()
    .min(1, { error: 'Escribí el mensaje.' })
    .max(MESSAGE_RULES.maxLength, { error: `El mensaje puede tener hasta ${MESSAGE_RULES.maxLength} caracteres.` }),
});
export type MessageInput = z.infer<typeof messageInputSchema>;

/**
 * Página de mensajes. Sin cursor: los más recientes. `before` trae los
 * anteriores (desplazarse hacia arriba); `after` trae los nuevos desde el
 * último que ya se tiene (lo que pregunta la web cada pocos segundos).
 */
export const messagesQuerySchema = z
  .object({
    before: z.string().max(200).optional(),
    after: z.string().max(200).optional(),
  })
  .refine((q) => !(q.before && q.after), { error: 'Pedí mensajes anteriores o nuevos, no los dos.' });
export type MessagesQuery = z.infer<typeof messagesQuerySchema>;

export interface ChatMessage {
  id: string;
  body: string;
  createdAt: string;
  senderUserId: string;
  senderName: string;
  /** true si lo escribió el cliente. */
  fromClient: boolean;
  /** true si lo escribió quien pregunta. */
  mine: boolean;
  /** Para pedir la página siguiente o los nuevos desde este mensaje. */
  cursor: string;
}

export interface MessagePage {
  /** Del más viejo al más nuevo. */
  items: ChatMessage[];
  /** Hay mensajes anteriores a esta página (solo sin cursor o con `before`). */
  hasMore: boolean;
  /** Hasta cuándo leyó la otra parte: el cliente o, en el portal, el equipo (la lectura más reciente). */
  readByOtherSideAt: string | null;
}

export const conversationsQuerySchema = z.object({
  /** Solo los clientes que atiendo (profesional principal o equipo de atención). */
  mine: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type ConversationsQuery = z.infer<typeof conversationsQuerySchema>;

export interface ConversationSummary {
  clientId: string;
  clientName: string;
  clientCode: string | null;
  lastMessageAt: string;
  /** El último mensaje, recortado. */
  preview: string;
  lastFromClient: boolean;
  /** Hay mensajes que no he leído (solo cuenta en los clientes que atiendo). */
  unread: boolean;
  /** Atiendo a este cliente (profesional principal o equipo de atención). */
  inMyCare: boolean;
}

export interface UnreadMessages {
  /** Chats con mensajes sin leer (equipo) o mensajes sin leer (portal), hasta MESSAGE_RULES.unreadCap + 1. */
  count: number;
}

/** Recorta el texto de un mensaje para la lista de chats. */
export function messagePreview(body: string, max = 120): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** Marcar leído hasta un mensaje (su cursor). Sin cursor, hasta el último del chat. */
export const messageReadSchema = z.object({ upTo: z.string().max(200).optional() });
export type MessageReadInput = z.infer<typeof messageReadSchema>;
