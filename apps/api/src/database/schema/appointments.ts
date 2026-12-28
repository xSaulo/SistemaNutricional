import { sql } from 'drizzle-orm';
import { boolean, numeric, pgTable, primaryKey, smallint, text, time, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { AppointmentMode, AppointmentStatus } from '@sn/shared';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const newId = sql`app.uuid_v7()`;

/** Servicios que ofrece la organización. */
export const services = pgTable(
  'services',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    name: text('name').notNull(),
    description: text('description'),
    specialtyCode: text('specialty_code'),
    durationMin: smallint('duration_min'),
    price: numeric('price', { precision: 12, scale: 2 }),
    currency: text('currency'),
    isVisible: boolean('is_visible').notNull().default(true),
    sortOrder: smallint('sort_order').notNull().default(0),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

/** Horario de atención de cada profesional (día 1 = lunes, horas en la zona de la organización). */
export const membershipAvailability = pgTable(
  'membership_availability',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    membershipId: uuid('membership_id').notNull(),
    dayOfWeek: smallint('day_of_week').notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
    slotMinutes: smallint('slot_minutes').notNull().default(30),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

/** Duración de cada cita y hora de almuerzo de cada profesional (D146). */
export const membershipBookingSettings = pgTable(
  'membership_booking_settings',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    membershipId: uuid('membership_id').notNull(),
    appointmentMinutes: smallint('appointment_minutes'),
    lunchStart: time('lunch_start'),
    lunchEnd: time('lunch_end'),
    minNoticeMinutes: smallint('min_notice_minutes'),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const appointments = pgTable(
  'appointments',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    clientId: uuid('client_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    serviceId: uuid('service_id'),
    startsAt: ts('starts_at').notNull(),
    endsAt: ts('ends_at').notNull(),
    status: text('status').$type<AppointmentStatus>().notNull().default('requested'),
    mode: text('mode').$type<AppointmentMode>().notNull().default('in_person'),
    location: text('location'),
    meetingUrl: text('meeting_url'),
    notes: text('notes'),
    cancelledReason: text('cancelled_reason'),
    cancelledBy: uuid('cancelled_by'),
    remindedAt: ts('reminded_at'),
    createdBy: uuid('created_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);
