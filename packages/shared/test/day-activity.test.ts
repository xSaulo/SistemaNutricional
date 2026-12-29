import { describe, expect, it } from 'vitest';
import { buildDayEvents, type ClientDayActivity, dayTotals } from '../src';

const base: ClientDayActivity = { date: '2026-12-29', today: '2026-12-29', checklist: null, training: null, photos: null, questionnaires: null, messages: null };

const log = (status: 'completed' | 'partial' | 'skipped', updatedAt: string) => ({
  id: `log-${status}`,
  routineId: 'r',
  sessionId: 's',
  sessionName: 'Torso',
  performedOn: '2026-12-29',
  status,
  perceivedEffort: null,
  rating: null,
  durationMin: status === 'skipped' ? null : 45,
  comment: null,
  exercises: [],
  updatedAt,
});

describe('Seguimiento del día', () => {
  it('sin permisos no hay números ni movimientos', () => {
    expect(buildDayEvents(base)).toEqual([]);
    expect(dayTotals(base)).toMatchObject({ meals: null, water: null, workouts: null, photos: null, messages: null, scorePct: null, events: 0 });
  });

  it('ordena el entrenamiento, el cuestionario y los mensajes por hora', () => {
    const a: ClientDayActivity = {
      ...base,
      training: {
        routineName: 'Fuerza',
        sessions: [
          { sessionId: 's', name: 'Torso', planned: true, log: log('completed', '2026-12-29T23:00:00Z') },
          { sessionId: 's2', name: 'Pierna', planned: true, log: null },
        ],
      },
      questionnaires: [
        {
          id: 'q',
          clientId: 'c',
          templateId: 't',
          templateName: 'Cuestionario semanal',
          templateVersion: 1,
          periodStart: '2026-12-21',
          sentAt: '2026-12-28T12:00:00Z',
          dueAt: '2026-12-30T12:00:00Z',
          submittedAt: '2026-12-29T14:00:00Z',
          status: 'submitted',
          reviewedAt: null,
          reviewedByName: null,
          editable: true,
        },
      ],
      messages: { fromClient: 7, fromTeam: 0, recent: [{ id: 'm', body: 'x'.repeat(200), createdAt: '2026-12-29T15:00:00Z' }] },
    };
    const events = buildDayEvents(a);
    expect(events.map((e) => e.kind)).toEqual(['questionnaire', 'message', 'workout']);
    expect(events[2]).toMatchObject({ title: 'Torso', detail: 'Completa · 45 min', tone: 'done' });
    expect(events[1]!.detail).toHaveLength(120);
    // Los mensajes que no vienen completos también cuentan como movimientos.
    expect(dayTotals(a)).toMatchObject({ workouts: { done: 1, planned: 2 }, questionnaires: 1, messages: 7, events: 9 });
  });

  it('una sesión que no hizo cuenta como movimiento pero no como hecha', () => {
    const a: ClientDayActivity = { ...base, training: { routineName: null, sessions: [{ sessionId: 's', name: 'Torso', planned: true, log: log('skipped', '2026-12-29T23:00:00Z') }] } };
    expect(buildDayEvents(a)[0]).toMatchObject({ tone: 'skipped', detail: 'No la hizo' });
    expect(dayTotals(a).workouts).toEqual({ done: 0, planned: 1 });
  });
});
