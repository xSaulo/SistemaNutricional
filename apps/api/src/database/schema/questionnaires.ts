import { sql } from 'drizzle-orm';
import { boolean, date, integer, jsonb, numeric, pgTable, primaryKey, smallint, text, time, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { QuestionnaireResponseStatus, QuestionnaireTemplateStatus, QuestionType } from '@sn/shared';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const newId = sql`app.uuid_v7()`;

/** Plantillas: organization_id NULL = plantilla inicial de la plataforma. */
export const questionnaireTemplates = pgTable('questionnaire_templates', {
  id: uuid('id').primaryKey().default(newId),
  organizationId: uuid('organization_id'),
  code: text('code'),
  familyId: uuid('family_id').notNull(),
  kind: text('kind').$type<'weekly_checkin' | 'intake' | 'custom'>().notNull().default('weekly_checkin'),
  name: text('name').notNull(),
  description: text('description'),
  version: integer('version').notNull().default(1),
  status: text('status').$type<QuestionnaireTemplateStatus>().notNull().default('draft'),
  parentTemplateId: uuid('parent_template_id'),
  createdBy: uuid('created_by'),
  publishedAt: ts('published_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const questionnaireQuestions = pgTable('questionnaire_questions', {
  id: uuid('id').primaryKey().default(newId),
  templateId: uuid('template_id').notNull(),
  organizationId: uuid('organization_id'),
  key: text('key').notNull(),
  prompt: text('prompt').notNull(),
  questionType: text('question_type').$type<QuestionType>().notNull(),
  scaleMin: smallint('scale_min'),
  scaleMax: smallint('scale_max'),
  options: jsonb('options').$type<string[] | null>(),
  isRequired: boolean('is_required').notNull().default(false),
  sortOrder: smallint('sort_order').notNull().default(0),
});

export const clientQuestionnaireSchedules = pgTable(
  'client_questionnaire_schedules',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    clientId: uuid('client_id').notNull(),
    templateId: uuid('template_id').notNull(),
    dayOfWeek: smallint('day_of_week').notNull(),
    sendTime: time('send_time').notNull(),
    everyNWeeks: smallint('every_n_weeks').notNull().default(1),
    responseWindowHours: integer('response_window_hours').notNull().default(48),
    startsOn: date('starts_on').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    nextSendAt: ts('next_send_at'),
    createdBy: uuid('created_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const questionnaireResponses = pgTable(
  'questionnaire_responses',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    clientId: uuid('client_id').notNull(),
    templateId: uuid('template_id').notNull(),
    scheduleId: uuid('schedule_id'),
    periodStart: date('period_start').notNull(),
    sentAt: ts('sent_at').notNull().defaultNow(),
    dueAt: ts('due_at').notNull(),
    submittedAt: ts('submitted_at'),
    status: text('status').$type<QuestionnaireResponseStatus>().notNull().default('pending'),
    reviewedBy: uuid('reviewed_by'),
    reviewedAt: ts('reviewed_at'),
    professionalNotes: text('professional_notes'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const questionnaireAnswers = pgTable(
  'questionnaire_answers',
  {
    organizationId: uuid('organization_id').notNull(),
    responseId: uuid('response_id').notNull(),
    questionId: uuid('question_id').notNull(),
    clientId: uuid('client_id').notNull(),
    questionKey: text('question_key').notNull(),
    periodStart: date('period_start').notNull(),
    valueNumber: numeric('value_number', { mode: 'number' }),
    valueText: text('value_text'),
    valueJson: jsonb('value_json').$type<string[] | null>(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.responseId, t.questionId] })],
);
