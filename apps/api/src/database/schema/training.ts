import { sql } from 'drizzle-orm';
import { boolean, date, integer, jsonb, pgTable, primaryKey, smallint, text, time, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { WorkoutSet } from '@sn/shared';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const newId = sql`app.uuid_v7()`;

/** Catálogo global de grupos musculares. */
export const muscleGroups = pgTable('muscle_groups', {
  id: uuid('id').primaryKey().default(newId),
  code: text('code').notNull(),
  name: text('name').notNull(),
  bodyRegion: text('body_region'),
  sortOrder: smallint('sort_order').notNull().default(0),
});

/** Ejercicios: organization_id NULL = biblioteca de la plataforma. */
export const exercises = pgTable('exercises', {
  id: uuid('id').primaryKey().default(newId),
  organizationId: uuid('organization_id'),
  code: text('code'),
  name: text('name').notNull(),
  searchText: text('search_text').generatedAlwaysAs(sql`app.normalize_text(name)`),
  primaryMuscleGroupId: uuid('primary_muscle_group_id'),
  equipment: text('equipment'),
  difficulty: text('difficulty'),
  instructions: text('instructions'),
  isActive: boolean('is_active').notNull().default(true),
  createdBy: uuid('created_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const exerciseMuscleGroups = pgTable(
  'exercise_muscle_groups',
  {
    exerciseId: uuid('exercise_id').notNull(),
    muscleGroupId: uuid('muscle_group_id').notNull(),
    organizationId: uuid('organization_id'),
    isPrimary: boolean('is_primary').notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.exerciseId, t.muscleGroupId] })],
);

export const exerciseMedia = pgTable('exercise_media', {
  id: uuid('id').primaryKey().default(newId),
  exerciseId: uuid('exercise_id').notNull(),
  organizationId: uuid('organization_id'),
  kind: text('kind').$type<'image' | 'video' | 'link'>().notNull(),
  fileId: uuid('file_id'),
  url: text('url'),
  caption: text('caption'),
  sortOrder: smallint('sort_order').notNull().default(0),
  createdBy: uuid('created_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const trainingRoutines = pgTable(
  'training_routines',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    clientId: uuid('client_id'),
    isTemplate: boolean('is_template').notNull().default(false),
    name: text('name').notNull(),
    goal: text('goal'),
    status: text('status').$type<'draft' | 'active' | 'archived'>().notNull().default('draft'),
    version: integer('version').notNull().default(1),
    validFrom: date('valid_from'),
    validTo: date('valid_to'),
    notes: text('notes'),
    basedOnRoutineId: uuid('based_on_routine_id'),
    createdBy: uuid('created_by'),
    publishedAt: ts('published_at'),
    archivedAt: ts('archived_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const routineSessions = pgTable(
  'routine_sessions',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    routineId: uuid('routine_id').notNull(),
    name: text('name').notNull(),
    daysOfWeek: smallint('days_of_week').notNull().default(0),
    scheduledTime: time('scheduled_time'),
    focus: text('focus'),
    sortOrder: smallint('sort_order').notNull().default(0),
    notes: text('notes'),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const routineExercises = pgTable(
  'routine_exercises',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    sessionId: uuid('session_id').notNull(),
    exerciseId: uuid('exercise_id').notNull(),
    sortOrder: smallint('sort_order').notNull().default(0),
    blockLabel: text('block_label'),
    sets: smallint('sets'),
    reps: text('reps'),
    load: text('load'),
    restSeconds: smallint('rest_seconds'),
    tempo: text('tempo'),
    effort: text('effort'),
    duration: text('duration'),
    distance: text('distance'),
    notes: text('notes'),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

/** Campos de los ejercicios que cada persona ve en el editor de rutinas (D162). */
export const routineEditorSettings = pgTable(
  'routine_editor_settings',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    membershipId: uuid('membership_id').notNull(),
    exerciseFields: text('exercise_fields').array().notNull(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const workoutLogs = pgTable(
  'workout_logs',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    clientId: uuid('client_id').notNull(),
    routineId: uuid('routine_id').notNull(),
    sessionId: uuid('session_id').notNull(),
    performedOn: date('performed_on').notNull(),
    status: text('status').$type<'completed' | 'partial' | 'skipped'>().notNull().default('completed'),
    perceivedEffort: smallint('perceived_effort'),
    rating: smallint('rating'),
    comment: text('comment'),
    durationMin: smallint('duration_min'),
    completedAt: ts('completed_at'),
    recordedBy: uuid('recorded_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const workoutLogExercises = pgTable(
  'workout_log_exercises',
  {
    organizationId: uuid('organization_id').notNull(),
    workoutLogId: uuid('workout_log_id').notNull(),
    routineExerciseId: uuid('routine_exercise_id').notNull(),
    completed: boolean('completed').notNull().default(true),
    setsDone: jsonb('sets_done').$type<WorkoutSet[]>().notNull().default([]),
    note: text('note'),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.workoutLogId, t.routineExerciseId] })],
);
