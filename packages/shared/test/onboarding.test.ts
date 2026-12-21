import { describe, expect, it } from 'vitest';
import { buildOnboarding, type OnboardingFacts } from '../src';

const blank: OnboardingFacts = {
  consents: { granted: 0, required: 2 },
  intake: { hasGoals: false, hasActivity: false, started: false },
  consultations: { count: 0, lastAt: null },
  measurements: { count: 0, lastAt: null },
  mealPlan: 'none',
  routine: 'none',
  portal: { access: false, hasEmail: true },
  questionnaire: { active: false },
  appointment: null,
};

describe('buildOnboarding', () => {
  it('un cliente recién creado empieza por el consentimiento', () => {
    const o = buildOnboarding(blank);
    expect(o.steps.map((s) => s.key)).toEqual([
      'consent',
      'intake',
      'consultation',
      'measurements',
      'mealPlan',
      'routine',
      'portal',
      'questionnaire',
      'appointment',
    ]);
    expect(o.total).toBe(7);
    expect(o.done).toBe(0);
    expect(o.next).toBe('consent');
    expect(o.complete).toBe(false);
  });

  it('lo que va a medias queda en curso y el siguiente es el primero sin terminar', () => {
    const o = buildOnboarding({
      ...blank,
      consents: { granted: 2, required: 2 },
      intake: { hasGoals: true, hasActivity: false, started: true },
      mealPlan: 'draft',
      appointment: { startsAt: '2026-12-28T15:00:00.000Z', status: 'requested' },
    });
    const state = Object.fromEntries(o.steps.map((s) => [s.key, s.state]));
    expect(state).toMatchObject({ consent: 'done', intake: 'doing', mealPlan: 'doing', appointment: 'doing' });
    expect(o.steps.find((s) => s.key === 'intake')?.note).toBe('Falta el nivel de actividad');
    expect(o.next).toBe('intake');
    expect(o.done).toBe(1);
  });

  it('los opcionales no cuentan para terminar', () => {
    const o = buildOnboarding({
      ...blank,
      consents: { granted: 2, required: 2 },
      intake: { hasGoals: true, hasActivity: true, started: true },
      consultations: { count: 1, lastAt: '2026-12-20T15:00:00.000Z' },
      measurements: { count: 2, lastAt: '2026-12-20T15:00:00.000Z' },
      mealPlan: 'active',
      portal: { access: true, hasEmail: true },
      appointment: { startsAt: '2026-12-28T15:00:00.000Z', status: 'confirmed' },
    });
    expect(o.complete).toBe(true);
    expect(o.done).toBe(7);
    // Con todo lo obligatorio listo, sugiere el primer opcional.
    expect(o.next).toBe('routine');
    expect(o.steps.find((s) => s.key === 'measurements')?.note).toBe('2 tomas de medidas');
  });

  it('sin permiso para ver un paso, no aparece ni cuenta', () => {
    const o = buildOnboarding({ portal: { access: false, hasEmail: false }, consents: { granted: 0, required: 2 } });
    expect(o.steps.map((s) => s.key)).toEqual(['consent', 'portal']);
    expect(o.total).toBe(2);
    expect(o.steps.find((s) => s.key === 'portal')?.note).toBe('Primero agregale un correo');
  });
});
