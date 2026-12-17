import { describe, expect, it } from 'vitest';
import { dayInMask, nextReminderFire, reminderCreateSchema, reminderDateOf } from '../src';

const TZ = 'America/Costa_Rica'; // UTC-6, sin horario de verano

describe('recordatorios', () => {
  it('reconoce los días de la máscara (lunes = bit 1)', () => {
    expect(dayInMask(1, '2026-12-14')).toBe(true); // lunes
    expect(dayInMask(1, '2026-12-15')).toBe(false);
    expect(dayInMask(64, '2026-12-20')).toBe(true); // domingo
  });

  it('da el aviso de hoy si todavía no pasó la hora', () => {
    const fire = nextReminderFire({ timeOfDay: '07:30', daysOfWeek: 127, graceMinutes: 0 }, TZ, new Date('2026-12-17T12:00:00Z'));
    expect(fire).toEqual({ date: '2026-12-17', fireAt: new Date('2026-12-17T13:30:00Z') });
  });

  it('pasa al día siguiente cuando la hora ya pasó', () => {
    const fire = nextReminderFire({ timeOfDay: '07:30', daysOfWeek: 127, graceMinutes: 0 }, TZ, new Date('2026-12-17T13:30:00Z'));
    expect(fire?.date).toBe('2026-12-18');
  });

  it('suma la espera y salta los días que no están en la máscara', () => {
    // Solo lunes (bit 1) a las 23:50 con 30 min de espera: el aviso cae el martes 00:20.
    const fire = nextReminderFire({ timeOfDay: '23:50', daysOfWeek: 1, graceMinutes: 30 }, TZ, new Date('2026-12-17T12:00:00Z'));
    expect(fire).toEqual({ date: '2026-12-21', fireAt: new Date('2026-12-22T06:20:00Z') });
    expect(reminderDateOf(fire!.fireAt, 30, TZ)).toBe('2026-12-21');
  });

  it('el aviso de ayer que cae hoy por la espera no se pierde', () => {
    // Lunes 23:50 + 30 min = martes 00:20 hora local; consultado el martes 00:05.
    const fire = nextReminderFire({ timeOfDay: '23:50', daysOfWeek: 1, graceMinutes: 30 }, TZ, new Date('2026-12-22T06:05:00Z'));
    expect(fire?.date).toBe('2026-12-21');
  });

  it('sin días no hay aviso', () => {
    expect(nextReminderFire({ timeOfDay: '07:30', daysOfWeek: 0, graceMinutes: 0 }, TZ)).toBeNull();
  });

  it('valida lo que se crea a mano', () => {
    expect(reminderCreateSchema.safeParse({ itemType: 'water', title: 'Agua', timeOfDay: '10:00' }).success).toBe(true);
    const bad = reminderCreateSchema.safeParse({ itemType: 'meal', title: '', timeOfDay: '25:00', daysOfWeek: 0 });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues.map((i) => i.path[0]).sort()).toEqual(['daysOfWeek', 'itemType', 'timeOfDay', 'title']);
  });
});
