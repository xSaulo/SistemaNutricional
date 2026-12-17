import { describe, expect, it } from 'vitest';
import { routineContentSchema, workoutLogInputSchema, youTubeVideoId } from '../src';

describe('youTubeVideoId', () => {
  it('reconoce los enlaces de YouTube', () => {
    expect(youTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(youTubeVideoId('https://youtube.com/watch?feature=share&v=dQw4w9WgXcQ&t=10')).toBe('dQw4w9WgXcQ');
    expect(youTubeVideoId('https://youtu.be/dQw4w9WgXcQ?si=abc')).toBe('dQw4w9WgXcQ');
    expect(youTubeVideoId('https://m.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(youTubeVideoId('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  });
  it('rechaza lo que no es YouTube', () => {
    expect(youTubeVideoId('https://vimeo.com/123')).toBeNull();
    expect(youTubeVideoId('https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(youTubeVideoId('javascript:alert(1)')).toBeNull();
    expect(youTubeVideoId('https://www.youtube.com/watch?v=corto')).toBeNull();
    expect(youTubeVideoId('https://www.youtube.com/channel/UC123')).toBeNull();
  });
});

describe('rutinas', () => {
  const exercise = { exerciseId: '0190f3a0-0000-7000-8000-000000000001' };
  it('exige al menos un ejercicio por sesión y acepta números como texto', () => {
    const bad = routineContentSchema.safeParse({ name: 'Fuerza', sessions: [{ name: 'Día A', exercises: [] }] });
    expect(bad.success).toBe(false);
    const ok = routineContentSchema.parse({ name: 'Fuerza', sessions: [{ name: 'Día A', daysOfWeek: 1 | 4, exercises: [{ ...exercise, sets: '4', restSeconds: '90' }] }] });
    expect(ok.sessions[0]!.exercises[0]!.sets).toBe(4);
    expect(ok.sessions[0]!.exercises[0]!.restSeconds).toBe(90);
  });
  it('valida las series del registro', () => {
    const parsed = workoutLogInputSchema.parse({
      date: '2026-12-17',
      sessionId: '0190f3a0-0000-7000-8000-000000000002',
      exercises: [{ routineExerciseId: '0190f3a0-0000-7000-8000-000000000003', sets: [{ reps: '10', loadKg: '22,5' }] }],
    });
    expect(parsed.exercises[0]!.sets[0]).toEqual({ reps: 10, loadKg: 22.5 });
    expect(workoutLogInputSchema.safeParse({ date: '2026-02-30', sessionId: '0190f3a0-0000-7000-8000-000000000002' }).success).toBe(false);
  });
});
