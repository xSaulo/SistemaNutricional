import { sql } from 'drizzle-orm';
import { boolean, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const newId = sql`app.uuid_v7()`;

export const conversations = pgTable(
  'conversations',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    clientId: uuid('client_id').notNull(),
    status: text('status').$type<'open' | 'closed'>().notNull().default('open'),
    lastMessageAt: ts('last_message_at'),
    lastMessageBy: uuid('last_message_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const conversationParticipants = pgTable(
  'conversation_participants',
  {
    organizationId: uuid('organization_id').notNull(),
    conversationId: uuid('conversation_id').notNull(),
    userId: uuid('user_id').notNull(),
    role: text('role').$type<'client' | 'professional'>().notNull(),
    lastReadAt: ts('last_read_at'),
    muted: boolean('muted').notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.conversationId, t.userId] })],
);

/** Particionada por mes: la llave incluye created_at. */
export const messages = pgTable(
  'messages',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    createdAt: ts('created_at').notNull().defaultNow(),
    conversationId: uuid('conversation_id').notNull(),
    clientId: uuid('client_id').notNull(),
    senderUserId: uuid('sender_user_id').notNull(),
    body: text('body'),
    attachmentFileIds: uuid('attachment_file_ids').array().notNull().default(sql`'{}'`),
    editedAt: ts('edited_at'),
    deletedAt: ts('deleted_at'),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.createdAt, t.id] })],
);
