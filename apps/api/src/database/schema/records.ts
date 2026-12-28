import { sql } from 'drizzle-orm';
import { boolean, date, integer, jsonb, numeric, pgTable, primaryKey, smallint, text, time, timestamp, uuid } from 'drizzle-orm/pg-core';
import { inet } from './types';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const newId = sql`app.uuid_v7()`;

/** Objetivos, hábitos y preferencias (1 a 1 con el cliente). */
export const clientIntake = pgTable(
  'client_intake',
  {
    organizationId: uuid('organization_id').notNull(),
    clientId: uuid('client_id').notNull(),
    goals: text('goals').array().notNull().default(sql`'{}'`),
    goalNotes: text('goal_notes'),
    activityLevel: text('activity_level'),
    sleepHours: numeric('sleep_hours', { mode: 'number' }),
    stressLevel: smallint('stress_level'),
    smoking: text('smoking'),
    alcohol: text('alcohol'),
    mealsPerDay: smallint('meals_per_day'),
    waterIntakeL: numeric('water_intake_l', { mode: 'number' }),
    eatingHabits: jsonb('eating_habits').notNull().default({}),
    foodPreferences: text('food_preferences'),
    observations: text('observations'),
    customFields: jsonb('custom_fields').$type<Record<string, unknown>>().notNull().default({}),
    updatedBy: uuid('updated_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.clientId] })],
);

export const clientConditions = pgTable(
  'client_conditions',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    clientId: uuid('client_id').notNull(),
    kind: text('kind').notNull(),
    name: text('name').notNull(),
    code: text('code'),
    severity: text('severity'),
    relationship: text('relationship'),
    details: text('details'),
    onsetDate: date('onset_date'),
    resolvedAt: date('resolved_at'),
    isActive: boolean('is_active').notNull().default(true),
    recordedBy: uuid('recorded_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const clientMedications = pgTable(
  'client_medications',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    clientId: uuid('client_id').notNull(),
    kind: text('kind').notNull(),
    name: text('name').notNull(),
    dose: text('dose'),
    frequency: text('frequency'),
    reason: text('reason'),
    timingNote: text('timing_note'),
    scheduledTime: time('scheduled_time'),
    daysOfWeek: smallint('days_of_week'),
    startedOn: date('started_on'),
    endedOn: date('ended_on'),
    isActive: boolean('is_active').notNull().default(true),
    notes: text('notes'),
    recordedBy: uuid('recorded_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const consultations = pgTable(
  'consultations',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    clientId: uuid('client_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    specialtyCode: text('specialty_code'),
    appointmentId: uuid('appointment_id'),
    consultationType: text('consultation_type').notNull().default('follow_up'),
    occurredAt: ts('occurred_at').notNull(),
    durationMin: smallint('duration_min'),
    reason: text('reason'),
    notes: text('notes'),
    assessment: text('assessment'),
    planNotes: text('plan_notes'),
    nextVisitOn: date('next_visit_on'),
    customFields: jsonb('custom_fields').$type<Record<string, unknown>>().notNull().default({}),
    closedAt: ts('closed_at'),
    createdBy: uuid('created_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const clientDocuments = pgTable(
  'client_documents',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    clientId: uuid('client_id').notNull(),
    fileId: uuid('file_id').notNull(),
    category: text('category').notNull(),
    title: text('title').notNull(),
    documentDate: date('document_date'),
    notes: text('notes'),
    uploadedBy: uuid('uploaded_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    deletedAt: ts('deleted_at'),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

/** Textos de consentimiento. organization_id NULL = plantilla de la plataforma. */
export const consentDocuments = pgTable('consent_documents', {
  id: uuid('id').primaryKey().default(newId),
  organizationId: uuid('organization_id'),
  kind: text('kind').notNull(),
  version: integer('version').notNull(),
  title: text('title').notNull(),
  bodyMd: text('body_md').notNull(),
  effectiveFrom: date('effective_from').notNull(),
  publishedAt: ts('published_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const clientConsents = pgTable(
  'client_consents',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    clientId: uuid('client_id').notNull(),
    consentDocumentId: uuid('consent_document_id').notNull(),
    kind: text('kind').notNull(),
    granted: boolean('granted').notNull(),
    decidedAt: ts('decided_at').notNull().defaultNow(),
    revokedAt: ts('revoked_at'),
    method: text('method').notNull(),
    recordedBy: uuid('recorded_by'),
    ip: inet('ip'),
    userAgent: text('user_agent'),
    evidenceFileId: uuid('evidence_file_id'),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);
