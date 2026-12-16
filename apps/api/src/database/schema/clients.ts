import { sql } from 'drizzle-orm';
import { boolean, date, jsonb, pgTable, primaryKey, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';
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
    searchText: text('search_text').generatedAlwaysAs(sql`app.normalize_text(first_name || ' ' || last_name || ' ' || code || ' ' || coalesce(email::text, ''))`),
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

export const clientCareTeam = pgTable(
  'client_care_team',
  {
    organizationId: uuid('organization_id').notNull(),
    clientId: uuid('client_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    role: text('role').$type<'primary' | 'support'>().notNull().default('support'),
    specialtyCode: text('specialty_code'),
    assignedAt: ts('assigned_at').notNull().defaultNow(),
    endedAt: ts('ended_at'),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.clientId, t.membershipId] })],
);

export const customFieldDefinitions = pgTable(
  'custom_field_definitions',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    entity: text('entity').$type<'client' | 'client_intake' | 'consultation' | 'measurement_session'>().notNull(),
    key: text('key').notNull(),
    label: text('label').notNull(),
    fieldType: text('field_type').$type<'text' | 'long_text' | 'number' | 'date' | 'boolean' | 'select' | 'multiselect'>().notNull(),
    options: jsonb('options').$type<string[] | null>(),
    unit: text('unit'),
    isRequired: boolean('is_required').notNull().default(false),
    section: text('section'),
    sortOrder: smallint('sort_order').notNull().default(0),
    specialtyCode: text('specialty_code'),
    archivedAt: ts('archived_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);
