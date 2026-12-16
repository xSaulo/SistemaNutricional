import { sql } from 'drizzle-orm';
import { bigint, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { bytea } from './types';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export type FilePurpose =
  | 'client_document'
  | 'progress_photo'
  | 'device_report'
  | 'exercise_media'
  | 'branding'
  | 'plan_pdf'
  | 'report_pdf'
  | 'export'
  | 'message_attachment'
  | 'consent_evidence';

/** Metadatos de archivos. El contenido vive en el almacenamiento (disco local o S3). */
export const files = pgTable(
  'files',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(sql`app.uuid_v7()`),
    clientId: uuid('client_id'),
    uploadedBy: uuid('uploaded_by'),
    purpose: text('purpose').$type<FilePurpose>().notNull(),
    storageBucket: text('storage_bucket').notNull(),
    storageKey: text('storage_key').notNull(),
    originalName: text('original_name'),
    mimeType: text('mime_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    sha256: bytea('sha256'),
    status: text('status').$type<'pending' | 'ready' | 'quarantined' | 'deleted'>().notNull().default('pending'),
    createdAt: ts('created_at').notNull().defaultNow(),
    deletedAt: ts('deleted_at'),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);
