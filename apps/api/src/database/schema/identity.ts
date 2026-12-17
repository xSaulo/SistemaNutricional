import { sql } from 'drizzle-orm';
import { bigint, boolean, pgTable, primaryKey, smallint, text, timestamp, uuid, jsonb } from 'drizzle-orm/pg-core';
import { bytea, citext, inet } from './types';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const newId = sql`app.uuid_v7()`;

export const users = pgTable('users', {
  id: uuid('id').primaryKey().default(newId),
  email: citext('email').notNull(),
  passwordHash: text('password_hash'),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  phone: text('phone'),
  avatarUrl: text('avatar_url'),
  locale: text('locale').notNull().default('es-CR'),
  timezone: text('timezone').notNull().default('America/Costa_Rica'),
  status: text('status').$type<'active' | 'locked' | 'disabled'>().notNull().default('active'),
  emailVerifiedAt: ts('email_verified_at'),
  mfaEnabled: boolean('mfa_enabled').notNull().default(false),
  lastLoginAt: ts('last_login_at'),
  failedLoginCount: smallint('failed_login_count').notNull().default(0),
  lockedUntil: ts('locked_until'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const platformStaff = pgTable('platform_staff', {
  userId: uuid('user_id').primaryKey(),
  role: text('role').$type<'owner' | 'support' | 'billing'>().notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const userSessions = pgTable('user_sessions', {
  id: uuid('id').primaryKey().default(newId),
  userId: uuid('user_id').notNull(),
  organizationId: uuid('organization_id'),
  sessionKind: text('session_kind').$type<'member' | 'client'>().notNull(),
  refreshTokenHash: bytea('refresh_token_hash').notNull(),
  userAgent: text('user_agent'),
  ip: inet('ip'),
  createdAt: ts('created_at').notNull().defaultNow(),
  lastUsedAt: ts('last_used_at').notNull().defaultNow(),
  expiresAt: ts('expires_at').notNull(),
  revokedAt: ts('revoked_at'),
  replacedBy: uuid('replaced_by'),
});

export const authTokens = pgTable('auth_tokens', {
  id: uuid('id').primaryKey().default(newId),
  userId: uuid('user_id'),
  organizationId: uuid('organization_id'),
  purpose: text('purpose').$type<'email_verification' | 'password_reset' | 'invitation' | 'mfa_challenge'>().notNull(),
  tokenHash: bytea('token_hash').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  expiresAt: ts('expires_at').notNull(),
  usedAt: ts('used_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const specialties = pgTable('specialties', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  isActive: boolean('is_active').notNull().default(true),
});

export const roles = pgTable(
  'roles',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    key: text('key').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    isSystem: boolean('is_system').notNull().default(false),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const rolePermissions = pgTable(
  'role_permissions',
  {
    organizationId: uuid('organization_id').notNull(),
    roleId: uuid('role_id').notNull(),
    permission: text('permission').notNull(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.roleId, t.permission] })],
);

export const memberships = pgTable(
  'memberships',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    userId: uuid('user_id').notNull(),
    roleId: uuid('role_id').notNull(),
    specialtyCode: text('specialty_code'),
    professionalTitle: text('professional_title'),
    licenseNumber: text('license_number'),
    bio: text('bio'),
    status: text('status').$type<'invited' | 'active' | 'disabled'>().notNull().default('invited'),
    invitedBy: uuid('invited_by'),
    joinedAt: ts('joined_at'),
    disabledAt: ts('disabled_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const userMfaFactors = pgTable('user_mfa_factors', {
  id: uuid('id').primaryKey().default(newId),
  userId: uuid('user_id').notNull(),
  kind: text('kind').$type<'totp'>().notNull().default('totp'),
  secretEnc: bytea('secret_enc').notNull(),
  confirmedAt: ts('confirmed_at'),
  lastUsedStep: bigint('last_used_step', { mode: 'number' }),
  lastUsedAt: ts('last_used_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const userMfaRecoveryCodes = pgTable('user_mfa_recovery_codes', {
  id: uuid('id').primaryKey().default(newId),
  userId: uuid('user_id').notNull(),
  codeHash: bytea('code_hash').notNull(),
  usedAt: ts('used_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});
