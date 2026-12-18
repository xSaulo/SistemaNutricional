import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  date,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { citext } from './types';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const newId = sql`app.uuid_v7()`;

export const plans = pgTable('plans', {
  id: uuid('id').primaryKey().default(newId),
  code: text('code').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  priceMonthly: numeric('price_monthly', { precision: 12, scale: 2 }).notNull(),
  currency: char('currency', { length: 3 }).notNull(),
  trialDays: smallint('trial_days').notNull(),
  limits: jsonb('limits').$type<Record<string, number>>().notNull(),
  features: jsonb('features').$type<Record<string, boolean>>().notNull(),
  isPublic: boolean('is_public').notNull(),
  isActive: boolean('is_active').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey().default(newId),
  slug: citext('slug').notNull(),
  name: text('name').notNull(),
  legalName: text('legal_name'),
  taxId: text('tax_id'),
  countryCode: char('country_code', { length: 2 }).notNull().default('CR'),
  timezone: text('timezone').notNull().default('America/Costa_Rica'),
  locale: text('locale').notNull().default('es-CR'),
  currency: char('currency', { length: 3 }).notNull().default('CRC'),
  status: text('status').$type<'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled' | 'archived'>().notNull(),
  trialEndsAt: ts('trial_ends_at'),
  suspendedAt: ts('suspended_at'),
  suspensionReason: text('suspension_reason'),
  settings: jsonb('settings').$type<Record<string, unknown>>().notNull().default({}),
  requireMemberMfa: boolean('require_member_mfa').notNull().default(false),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const organizationBranding = pgTable('organization_branding', {
  organizationId: uuid('organization_id').primaryKey(),
  displayName: text('display_name'),
  logoFileId: uuid('logo_file_id'),
  faviconFileId: uuid('favicon_file_id'),
  primaryColor: text('primary_color'),
  secondaryColor: text('secondary_color'),
  accentColor: text('accent_color'),
  fontFamily: text('font_family'),
  theme: jsonb('theme').$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const organizationUsage = pgTable('organization_usage', {
  organizationId: uuid('organization_id').primaryKey(),
  professionals: integer('professionals').notNull().default(0),
  activeClients: integer('active_clients').notNull().default(0),
  storageBytes: bigint('storage_bytes', { mode: 'number' }).notNull().default(0),
  aiRequestsMonth: integer('ai_requests_month').notNull().default(0),
  usageMonth: date('usage_month').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const subscriptions = pgTable(
  'subscriptions',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    planId: uuid('plan_id').notNull(),
    status: text('status').$type<'trialing' | 'active' | 'past_due' | 'suspended' | 'cancelled' | 'expired'>().notNull(),
    billingCycle: text('billing_cycle').notNull().default('monthly'),
    price: numeric('price', { precision: 12, scale: 2 }).notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    trialStartsAt: ts('trial_starts_at'),
    trialEndsAt: ts('trial_ends_at'),
    currentPeriodStart: ts('current_period_start'),
    currentPeriodEnd: ts('current_period_end'),
    nextPlanId: uuid('next_plan_id'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const invoices = pgTable(
  'invoices',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    subscriptionId: uuid('subscription_id').notNull(),
    planId: uuid('plan_id').notNull(),
    number: text('number').notNull(),
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    status: text('status').$type<'open' | 'paid' | 'overdue' | 'void'>().notNull(),
    dueDate: date('due_date').notNull(),
    issuedAt: ts('issued_at').notNull().defaultNow(),
    paidAt: ts('paid_at'),
    voidedAt: ts('voided_at'),
    externalRef: text('external_ref'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const payments = pgTable(
  'payments',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    invoiceId: uuid('invoice_id').notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    method: text('method').$type<'sinpe' | 'bank_transfer' | 'card' | 'cash' | 'other'>().notNull(),
    gateway: text('gateway').notNull(),
    paidOn: date('paid_on').notNull(),
    reference: text('reference').notNull(),
    status: text('status').$type<'reported' | 'confirmed' | 'rejected'>().notNull(),
    reportedBy: uuid('reported_by'),
    reviewedAt: ts('reviewed_at'),
    rejectionReason: text('rejection_reason'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const subscriptionEvents = pgTable(
  'subscription_events',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    subscriptionId: uuid('subscription_id').notNull(),
    eventType: text('event_type').notNull(),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
    actorUserId: uuid('actor_user_id'),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const organizationSequences = pgTable(
  'organization_sequences',
  {
    organizationId: uuid('organization_id').notNull(),
    name: text('name').notNull(),
    nextValue: bigint('next_value', { mode: 'number' }).notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.name] })],
);
