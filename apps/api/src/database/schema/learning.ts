import { sql } from 'drizzle-orm';
import { boolean, pgTable, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/** Guías para el cliente. Catálogo: organization_id NULL = de la plataforma. */
export const learningResources = pgTable('learning_resources', {
  id: uuid('id').primaryKey().default(sql`app.uuid_v7()`),
  organizationId: uuid('organization_id'),
  code: text('code'),
  basedOnId: uuid('based_on_id'),
  category: text('category').notNull(),
  title: text('title').notNull(),
  summary: text('summary'),
  bodyMd: text('body_md').notNull(),
  isPublished: boolean('is_published').notNull().default(false),
  sortOrder: smallint('sort_order').notNull().default(0),
  createdBy: uuid('created_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});
