import { sql } from 'drizzle-orm';
import { boolean, jsonb, pgTable, primaryKey, smallint, text, time, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { NotificationCategory, NotificationChannel, ReminderItemType } from '@sn/shared';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const newId = sql`app.uuid_v7()`;

export type NotificationStatus = 'queued' | 'sent' | 'failed' | 'read' | 'cancelled';

export const pushSubscriptions = pgTable('push_subscriptions', {
  id: uuid('id').primaryKey().default(newId),
  userId: uuid('user_id').notNull(),
  endpoint: text('endpoint').notNull(),
  p256dh: text('p256dh').notNull(),
  authSecret: text('auth_secret').notNull(),
  userAgent: text('user_agent'),
  createdAt: ts('created_at').notNull().defaultNow(),
  lastSuccessAt: ts('last_success_at'),
  failureCount: smallint('failure_count').notNull().default(0),
  revokedAt: ts('revoked_at'),
});

export const notificationPreferences = pgTable(
  'notification_preferences',
  {
    organizationId: uuid('organization_id').notNull(),
    userId: uuid('user_id').notNull(),
    channel: text('channel').$type<NotificationChannel>().notNull(),
    category: text('category').$type<NotificationCategory>().notNull(),
    enabled: boolean('enabled').notNull().default(true),
    quietStart: time('quiet_start'),
    quietEnd: time('quiet_end'),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.userId, t.channel, t.category] })],
);

export const reminderRules = pgTable(
  'reminder_rules',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    clientId: uuid('client_id').notNull(),
    itemType: text('item_type').$type<ReminderItemType>().notNull(),
    refId: uuid('ref_id'),
    title: text('title').notNull(),
    timeOfDay: time('time_of_day').notNull(),
    daysOfWeek: smallint('days_of_week').notNull().default(127),
    graceMinutes: smallint('grace_minutes').notNull().default(0),
    channels: text('channels').array().notNull().default(sql`'{push}'`),
    source: text('source').$type<'plan' | 'manual'>().notNull().default('plan'),
    isActive: boolean('is_active').notNull().default(true),
    nextFireAt: ts('next_fire_at'),
    lastFiredAt: ts('last_fired_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const notifications = pgTable(
  'notifications',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    createdAt: ts('created_at').notNull().defaultNow(),
    userId: uuid('user_id').notNull(),
    clientId: uuid('client_id'),
    category: text('category').$type<NotificationCategory>().notNull(),
    title: text('title').notNull(),
    body: text('body'),
    data: jsonb('data').$type<{ url?: string }>().notNull().default({}),
    channel: text('channel').$type<NotificationChannel>().notNull(),
    status: text('status').$type<NotificationStatus>().notNull().default('queued'),
    dedupeKey: text('dedupe_key'),
    scheduledFor: ts('scheduled_for').notNull().defaultNow(),
    attempts: smallint('attempts').notNull().default(0),
    sentAt: ts('sent_at'),
    readAt: ts('read_at'),
    error: text('error'),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.createdAt, t.id] })],
);
