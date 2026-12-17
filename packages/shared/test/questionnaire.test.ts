import { describe, expect, it } from 'vitest';
import {
  checkAnswer,
  latestOccurrence,
  manualOccurrence,
  mondayOf,
  nextOccurrence,
  periodStartFor,
  questionKeyFrom,
  questionnaireContentSchema,
  questionnaireScheduleInputSchema,
  zonedDateTimeToUtc,
  type QuestionnaireCadence,
} from '../src';

const CR = 'America/Costa_Rica'; // UTC−6, sin horario de verano
const NY = 'America/New_York';

describe('calendario del cuestionario', () => {
  it('ubica el lunes y la semana evaluada', () => {
    expect(mondayOf('2026-12-17')).toBe('2026-12-14'); // jueves
    expect(mondayOf('2026-12-14')).toBe('2026-12-14');
    expect(mondayOf('2026-12-20')).toBe('2026-12-14'); // domingo
    // Enviado el lunes: evalúa la semana pasada. Enviado el domingo: la que termina ese día.
    expect(periodStartFor('2026-12-14')).toBe('2026-12-07');
    expect(periodStartFor('2026-12-20')).toBe('2026-12-14');
    expect(periodStartFor('2026-12-17')).toBe('2026-12-14');
  });

  it('pasa la hora local a UTC, también con horario de verano', () => {
    expect(zonedDateTimeToUtc('2026-12-20', '08:00', CR).toISOString()).toBe('2026-12-20T14:00:00.000Z');
    expect(zonedDateTimeToUtc('2026-07-05', '08:00', NY).toISOString()).toBe('2026-07-05T12:00:00.000Z');
    expect(zonedDateTimeToUtc('2026-12-20', '08:00', NY).toISOString()).toBe('2026-12-20T13:00:00.000Z');
  });

  const sundays: QuestionnaireCadence = { dayOfWeek: 7, sendTime: '18:00', everyNWeeks: 1, startsOn: '2026-12-01', responseWindowHours: 48 };

  it('da el último envío y el próximo', () => {
    // Jueves 17 de diciembre al mediodía en Costa Rica.
    const now = new Date('2026-12-17T18:00:00Z');
    const last = latestOccurrence(sundays, CR, now)!;
    expect(last.sendDate).toBe('2026-12-13');
    expect(last.sendAt.toISOString()).toBe('2026-12-14T00:00:00.000Z');
    expect(last.dueAt.toISOString()).toBe('2026-12-16T00:00:00.000Z');
    expect(last.periodStart).toBe('2026-12-07');
    expect(nextOccurrence(sundays, CR, now).sendDate).toBe('2026-12-20');
  });

  it('el mismo día, antes de la hora todavía no sale', () => {
    const before = new Date('2026-12-20T23:59:00Z'); // domingo 17:59 en Costa Rica
    expect(latestOccurrence(sundays, CR, before)!.sendDate).toBe('2026-12-13');
    expect(nextOccurrence(sundays, CR, before).sendDate).toBe('2026-12-20');
    const after = new Date('2026-12-21T00:00:00Z');
    expect(latestOccurrence(sundays, CR, after)!.sendDate).toBe('2026-12-20');
    expect(nextOccurrence(sundays, CR, after).sendDate).toBe('2026-12-27');
  });

  it('respeta la fecha de inicio y la frecuencia cada N semanas', () => {
    const now = new Date('2026-12-17T18:00:00Z');
    expect(latestOccurrence({ ...sundays, startsOn: '2026-12-15' }, CR, now)).toBeNull();
    expect(nextOccurrence({ ...sundays, startsOn: '2026-12-15' }, CR, now).sendDate).toBe('2026-12-20');
    // Cada dos semanas desde el lunes 1 de diciembre (semana del 30 de noviembre): domingos 6 y 20.
    const biweekly = { ...sundays, everyNWeeks: 2 };
    expect(latestOccurrence(biweekly, CR, now)!.sendDate).toBe('2026-12-06');
    expect(nextOccurrence(biweekly, CR, now).sendDate).toBe('2026-12-20');
    // Un inicio a media semana no envía antes de esa fecha.
    const mondays = { ...sundays, dayOfWeek: 1, startsOn: '2026-12-02' };
    expect(nextOccurrence(mondays, CR, new Date('2026-11-25T12:00:00Z')).sendDate).toBe('2026-12-07');
  });

  it('el envío manual evalúa la semana del día anterior', () => {
    const now = new Date('2026-12-14T15:00:00Z'); // lunes
    const occ = manualOccurrence(24, CR, now);
    expect(occ.periodStart).toBe('2026-12-07');
    expect(occ.dueAt.toISOString()).toBe('2026-12-15T15:00:00.000Z');
  });
});

describe('plantillas y respuestas', () => {
  it('saca llaves de las preguntas sin repetir y respeta las que vienen', () => {
    expect(questionKeyFrom('¿Cómo dormiste?')).toBe('como_dormiste');
    expect(questionKeyFrom('¿10 o más?')).toBe('p_10_o_mas');
    const r = questionnaireContentSchema.safeParse({
      name: 'Mío',
      questions: [
        { prompt: '¿Cómo dormiste?', questionType: 'scale', scaleMin: 1, scaleMax: 10 },
        { prompt: '¿Cómo dormiste?', questionType: 'long_text' },
        { key: 'energy', prompt: 'Energía', questionType: 'scale', scaleMin: 1, scaleMax: 5, options: ['x'] },
      ],
    });
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data.questions.map((q) => q.key)).toEqual(['como_dormiste', 'como_dormiste_2', 'energy']);
    expect(r.data.questions[2]!.options).toBeNull();
  });

  it('pide escala y opciones válidas', () => {
    const bad = questionnaireContentSchema.safeParse({
      name: 'Mío',
      questions: [
        { prompt: 'A', questionType: 'scale', scaleMin: 5, scaleMax: 5 },
        { prompt: 'B', questionType: 'single_choice', options: ['Sí'] },
      ],
    });
    expect(bad.success).toBe(false);
    const paths = bad.error!.issues.map((i) => i.path.join('.'));
    expect(paths).toEqual(expect.arrayContaining(['questions.0.scaleMax', 'questions.1.options']));
    const repeated = questionnaireContentSchema.safeParse({
      name: 'Mío',
      questions: [
        { key: 'x', prompt: 'C', questionType: 'text' },
        { key: 'x', prompt: 'D', questionType: 'text' },
      ],
    });
    expect(repeated.error?.issues.map((i) => i.path.join('.'))).toEqual(['questions.1.key']);
  });

  it('revisa cada respuesta contra su pregunta', () => {
    const scale = { questionType: 'scale' as const, scaleMin: 1, scaleMax: 10, options: null, isRequired: true };
    expect(checkAnswer(scale, 7)).toEqual({ stored: { valueNumber: 7, valueText: null, valueJson: null } });
    expect(checkAnswer(scale, 11)).toHaveProperty('error');
    expect(checkAnswer(scale, null)).toEqual({ error: 'Esta pregunta es obligatoria.' });
    expect(checkAnswer({ ...scale, isRequired: false }, '')).toEqual({ stored: null });
    const yes = { questionType: 'yes_no' as const, scaleMin: null, scaleMax: null, options: null, isRequired: false };
    expect(checkAnswer(yes, false)).toEqual({ stored: { valueNumber: 0, valueText: null, valueJson: null } });
    expect(checkAnswer(yes, 'sí')).toHaveProperty('error');
    const multi = { questionType: 'multiple_choice' as const, scaleMin: null, scaleMax: null, options: ['A', 'B', 'C'], isRequired: false };
    expect(checkAnswer(multi, ['C', 'A'])).toEqual({ stored: { valueNumber: null, valueText: null, valueJson: ['A', 'C'] } });
    expect(checkAnswer(multi, ['D'])).toHaveProperty('error');
    const text = { questionType: 'long_text' as const, scaleMin: null, scaleMax: null, options: null, isRequired: false };
    expect(checkAnswer(text, '  Bien  ')).toEqual({ stored: { valueNumber: null, valueText: 'Bien', valueJson: null } });
  });

  it('valida el horario', () => {
    const ok = questionnaireScheduleInputSchema.safeParse({ templateId: '0193f2a0-0000-7000-8000-00000000c001', dayOfWeek: '7', sendTime: '18:00' });
    expect(ok.success && ok.data).toMatchObject({ dayOfWeek: 7, everyNWeeks: 1, responseWindowHours: 48, isActive: true });
    const bad = questionnaireScheduleInputSchema.safeParse({ templateId: '0193f2a0-0000-7000-8000-00000000c001', dayOfWeek: 8, sendTime: '25:00', responseWindowHours: 0 });
    expect(bad.success).toBe(false);
  });
});
