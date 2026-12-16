import { sql } from 'drizzle-orm';
import { date, jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { bytea, citext } from './types';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const newId = sql`app.uuid_v7()`;

/** Perfil del cliente. search_text es una columna generada: no se escribe. */
export const clients = pgTable(
  'clients',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    userId: uuid('user_id'),
    code: text('code').notNull(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    birthDate: date('birth_date'),
    sex: text('sex').$type<'female' | 'male'>(),
    genderIdentity: text('gender_identity'),
    email: citext('email'),
    phone: text('phone'),
    nationalIdEnc: bytea('national_id_enc'),
    nationalIdHash: bytea('national_id_hash'),
    city: text('city'),
    occupation: text('occupation'),
    emergencyContact: jsonb('emergency_contact'),
    status: text('status').$type<'prospect' | 'active' | 'paused' | 'discharged' | 'archived'>().notNull().default('active'),
    source: text('source').notNull().default('manual'),
    primaryMembershipId: uuid('primary_membership_id'),
    tags: text('tags').array().notNull().default(sql`'{}'`),
    customFields: jsonb('custom_fields').$type<Record<string, unknown>>().notNull().default({}),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
    archivedAt: ts('archived_at'),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);
