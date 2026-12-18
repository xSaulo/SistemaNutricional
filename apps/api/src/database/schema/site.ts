import { sql } from 'drizzle-orm';
import { boolean, jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { citext } from './types';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const newId = sql`app.uuid_v7()`;

/** Página pública de cada organización (1 a 1). */
export const publicSites = pgTable('public_sites', {
  organizationId: uuid('organization_id').primaryKey(),
  isPublished: boolean('is_published').notNull().default(false),
  headline: text('headline'),
  aboutMd: text('about_md'),
  contactEmail: citext('contact_email'),
  contactPhone: text('contact_phone'),
  whatsapp: text('whatsapp'),
  address: text('address'),
  socialLinks: jsonb('social_links').$type<Record<string, string>>().notNull().default({}),
  sections: jsonb('sections').$type<string[]>().notNull().default(['services', 'contact_form']),
  seo: jsonb('seo').$type<{ title?: string | null; description?: string | null }>().notNull().default({}),
  publishedAt: ts('published_at'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
});

/** Solicitudes de contacto del sitio. */
export const leads = pgTable(
  'leads',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    fullName: text('full_name').notNull(),
    email: citext('email'),
    phone: text('phone'),
    message: text('message'),
    serviceId: uuid('service_id'),
    source: text('source').notNull().default('public_site'),
    status: text('status').$type<'new' | 'contacted' | 'converted' | 'discarded'>().notNull().default('new'),
    consentContact: boolean('consent_contact').notNull().default(false),
    convertedClientId: uuid('converted_client_id'),
    handledBy: uuid('handled_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);
