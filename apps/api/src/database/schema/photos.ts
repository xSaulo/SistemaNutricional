import { sql } from 'drizzle-orm';
import { date, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const progressPhotos = pgTable(
  'progress_photos',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(sql`app.uuid_v7()`),
    clientId: uuid('client_id').notNull(),
    fileId: uuid('file_id').notNull(),
    takenOn: date('taken_on', { mode: 'string' }).notNull(),
    pose: text('pose').$type<'front' | 'side' | 'back' | 'other'>(),
    notes: text('notes'),
    uploadedBy: uuid('uploaded_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    deletedAt: ts('deleted_at'),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);
