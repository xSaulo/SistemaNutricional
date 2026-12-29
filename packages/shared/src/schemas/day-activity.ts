import { z } from 'zod';
import { isRealDate } from '../dates';
import type { ChecklistDay } from './checklist';
import { MEAL_TYPES } from './nutrition';
import { PHOTO_POSES, type ProgressPhoto } from './photos';
import type { QuestionnaireResponseSummary } from './questionnaire';
import { WORKOUT_STATUS_LABELS, type WorkoutLog } from './training';

/**
 * Seguimiento del día (D160): lo que el cliente hizo en un día, junto, para el
 * equipo. No tiene tablas: cada parte la da su módulo y solo viene si quien
 * consulta tiene permiso de verla (si no, es null).
 */
export const dayActivityQuerySchema = z.object({
  date: z.string({ error: 'Indicá la fecha.' }).refine(isRealDate, { error: 'La fecha no es válida.' }).optional(),
});
export type DayActivityQuery = z.infer<typeof dayActivityQuerySchema>;

/** Cuántos mensajes del cliente se traen completos; el resto solo se cuenta. */
export const DAY_ACTIVITY_MESSAGES_MAX = 5;

export interface DayWorkoutSession {
  sessionId: string;
  name: string;
  /** Tocaba ese día según la rutina. */
  planned: boolean;
  log: WorkoutLog | null;
}

export interface DayMessage {
  id: string;
  body: string;
  createdAt: string;
}

export interface ClientDayActivity {
  date: string;
  /** Hoy en la zona de la organización. */
  today: string;
  /** Comidas, suplementos y agua (permiso adherence.read). */
  checklist: ChecklistDay | null;
  /** Sesiones de la rutina de ese día y lo registrado (training.routines.read). */
  training: { routineName: string | null; sessions: DayWorkoutSession[] } | null;
  /** Fotos que se subieron ese día (photos.read). Sin consentimiento no hay fotos. */
  photos: { consent: boolean; items: ProgressPhoto[] } | null;
  /** Cuestionarios que contestó ese día (questionnaires.read). */
  questionnaires: QuestionnaireResponseSummary[] | null;
  /** Mensajes de ese día (messages.manage): los del cliente, los últimos completos. */
  messages: { fromClient: number; fromTeam: number; recent: DayMessage[] } | null;
}

export type DayEventKind = 'meal' | 'supplement' | 'water' | 'workout' | 'photo' | 'questionnaire' | 'message';

/** Un movimiento del día, en orden de hora. */
export interface DayEvent {
  key: string;
  kind: DayEventKind;
  at: string;
  title: string;
  detail: string | null;
  /** done: lo cumplió; skipped: dijo que no lo hizo; info: lo demás. */
  tone: 'done' | 'skipped' | 'info';
}

const clip = (text: string, max = 120) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** Todo lo que el cliente hizo ese día, de la primera a la última hora. */
export function buildDayEvents(a: ClientDayActivity): DayEvent[] {
  const out: DayEvent[] = [];
  const c = a.checklist;
  if (c) {
    for (const m of c.meals) {
      if (!m.entry) continue;
      const option = m.options.length > 1 ? m.options.find((o) => o.id === m.entry!.optionId)?.label : undefined;
      const done = m.entry.status === 'done';
      out.push({
        key: `meal:${m.id}`,
        kind: 'meal',
        at: m.entry.recordedAt,
        title: m.name || MEAL_TYPES[m.mealType as keyof typeof MEAL_TYPES]?.label || 'Comida',
        detail: [done ? 'La cumplió' : 'No la hizo', option, m.entry.note].filter(Boolean).join(' · '),
        tone: done ? 'done' : 'skipped',
      });
    }
    for (const s of c.supplements) {
      if (!s.entry) continue;
      const done = s.entry.status === 'done';
      out.push({
        key: `supplement:${s.id}`,
        kind: 'supplement',
        at: s.entry.recordedAt,
        title: s.name,
        detail: [done ? 'Lo tomó' : 'No lo tomó', s.dose, s.entry.note].filter(Boolean).join(' · '),
        tone: done ? 'done' : 'skipped',
      });
    }
    for (const w of c.water.entries) {
      out.push({ key: `water:${w.id}`, kind: 'water', at: w.recordedAt, title: `${w.quantityMl} ml de agua`, detail: null, tone: 'done' });
    }
  }
  for (const s of a.training?.sessions ?? []) {
    if (!s.log) continue;
    const l = s.log;
    out.push({
      key: `workout:${l.id}`,
      kind: 'workout',
      at: l.updatedAt,
      title: s.name,
      detail: [l.status === 'skipped' ? 'No la hizo' : WORKOUT_STATUS_LABELS[l.status], l.durationMin ? `${l.durationMin} min` : null, l.comment].filter(Boolean).join(' · '),
      tone: l.status === 'skipped' ? 'skipped' : 'done',
    });
  }
  for (const p of a.photos?.items ?? []) {
    out.push({
      key: `photo:${p.id}`,
      kind: 'photo',
      at: p.createdAt,
      title: `Foto de progreso · ${PHOTO_POSES[p.pose]}`,
      detail: p.uploadedByClient ? null : `La subió ${p.uploadedByName ?? 'el equipo'}`,
      tone: 'info',
    });
  }
  for (const q of a.questionnaires ?? []) {
    if (!q.submittedAt) continue;
    out.push({ key: `questionnaire:${q.id}`, kind: 'questionnaire', at: q.submittedAt, title: `Contestó «${q.templateName}»`, detail: null, tone: 'done' });
  }
  for (const m of a.messages?.recent ?? []) {
    out.push({ key: `message:${m.id}`, kind: 'message', at: m.createdAt, title: 'Escribió un mensaje', detail: clip(m.body), tone: 'info' });
  }
  return out.sort((x, y) => x.at.localeCompare(y.at) || x.key.localeCompare(y.key));
}

export interface DayTotals {
  meals: { done: number; planned: number } | null;
  supplements: { done: number; planned: number } | null;
  water: { ml: number; goalMl: number } | null;
  workouts: { done: number; planned: number } | null;
  photos: number | null;
  questionnaires: number | null;
  messages: number | null;
  /** Comidas y suplementos que tocaban y no marcó. */
  pending: string[];
  /** De 0 a 100, el mismo del cumplimiento; null si no había nada planificado o no se puede ver. */
  scorePct: number | null;
  /** Cuántos movimientos tuvo el día. */
  events: number;
}

/** Los números de arriba del seguimiento. Una parte que no se puede ver es null. */
export function dayTotals(a: ClientDayActivity): DayTotals {
  const c = a.checklist;
  const s = c?.summary;
  const sessions = a.training?.sessions ?? [];
  const workoutsPlanned = sessions.filter((x) => x.planned).length;
  const workoutsDone = sessions.filter((x) => x.log && x.log.status !== 'skipped').length;
  const pending = c
    ? [
        ...c.meals.filter((m) => !m.entry).map((m) => m.name || MEAL_TYPES[m.mealType as keyof typeof MEAL_TYPES]?.label || 'Comida'),
        ...c.supplements.filter((x) => !x.entry).map((x) => x.name),
      ]
    : [];
  return {
    meals: s && s.mealsPlanned > 0 ? { done: s.mealsDone, planned: s.mealsPlanned } : null,
    supplements: s && s.supplementsPlanned > 0 ? { done: s.supplementsDone, planned: s.supplementsPlanned } : null,
    water: c && (c.water.goalMl > 0 || c.water.totalMl > 0) ? { ml: c.water.totalMl, goalMl: c.water.goalMl } : null,
    workouts: a.training && (workoutsPlanned > 0 || workoutsDone > 0) ? { done: workoutsDone, planned: workoutsPlanned } : null,
    photos: a.photos && a.photos.consent ? a.photos.items.length : null,
    questionnaires: a.questionnaires ? a.questionnaires.length : null,
    messages: a.messages ? a.messages.fromClient : null,
    pending,
    scorePct: s?.scorePct ?? null,
    events: buildDayEvents(a).length + Math.max(0, (a.messages?.fromClient ?? 0) - (a.messages?.recent.length ?? 0)),
  };
}
