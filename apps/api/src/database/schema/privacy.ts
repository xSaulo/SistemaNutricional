import { sql } from 'drizzle-orm';
import { bigint, date, pgTable, primaryKey, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { DataExportStatus, DataRequestStatus, DataRequestType } from '@sn/shared';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const newId = sql`app.uuid_v7()`;

/** Exportaciones de datos de un cliente (D98). */
export const dataExportRequests = pgTable(
  'data_export_requests',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    scope: text('scope').$type<'organization' | 'client'>().notNull().default('client'),
    clientId: uuid('client_id'),
    requestedBy: uuid('requested_by'),
    requestedFrom: text('requested_from').$type<'portal' | 'team'>().notNull(),
    status: text('status').$type<DataExportStatus>().notNull().default('pending'),
    attempts: smallint('attempts').notNull().default(0),
    fileId: uuid('file_id'),
    sizeBytes: bigint('size_bytes', { mode: 'number' }),
    error: text('error'),
    expiresAt: ts('expires_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    startedAt: ts('started_at'),
    completedAt: ts('completed_at'),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

/** Solicitudes del cliente sobre sus datos (D100). */
export const dataSubjectRequests = pgTable(
  'data_subject_requests',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    clientId: uuid('client_id').notNull(),
    requestType: text('request_type').$type<DataRequestType>().notNull(),
    status: text('status').$type<DataRequestStatus>().notNull().default('received'),
    channel: text('channel').$type<'portal' | 'team'>().notNull(),
    details: text('details'),
    receivedAt: ts('received_at').notNull().defaultNow(),
    dueOn: date('due_on', { mode: 'string' }).notNull(),
    createdBy: uuid('created_by'),
    resolvedAt: ts('resolved_at'),
    resolvedBy: uuid('resolved_by'),
    resolutionNotes: text('resolution_notes'),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);
