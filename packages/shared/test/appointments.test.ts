import { describe, expect, it } from 'vitest';
import {
  APPOINTMENT_RULES,
  agendaQuerySchema,
  appointmentCreateSchema,
  availabilityInputSchema,
  availableSlots,
  bookingDuration,
  dayBlocks,
  formatAppointmentWhen,
  scheduleWindows,
  serviceInputSchema,
  slotsQuerySchema,
  type SlotRequest,
} from '../src';

const TZ = 'America/Costa_Rica'; // UTC-6, sin horario de verano

// Lunes 21 de diciembre de 2026, 8:00 a. m. en Costa Rica.
const monday8 = new Date('2026-12-21T14:00:00Z');

const base = (over: Partial<SlotRequest> = {}): SlotRequest => ({
  windows: [{ dayOfWeek: 1, startTime: '09:00', endTime: '12:00', slotMinutes: 30 }],
  busy: [],
  from: '2026-12-21',
  to: '2026-12-21',
  durationMin: 60,
  timeZone: TZ,
  now: new Date('2026-12-20T12:00:00Z'),
  minNoticeHours: 2,
  maxDaysAhead: 30,
  ...over,
});

const hours = (slots: { startsAt: Date }[]) =>
  slots.map((s) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(s.startsAt));

describe('availableSlots', () => {
  it('ofrece cada paso de la ventana que alcanza para la duración', () => {
    expect(hours(availableSlots(base()))).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00']);
  });

  it('pasa la hora local a UTC', () => {
    const [first] = availableSlots(base());
    expect(first!.startsAt.toISOString()).toBe('2026-12-21T15:00:00.000Z');
    expect(first!.endsAt.toISOString()).toBe('2026-12-21T16:00:00.000Z');
  });

  it('salta los espacios que chocan con citas', () => {
    const busy = [{ startsAt: new Date('2026-12-21T16:00:00Z'), endsAt: new Date('2026-12-21T16:30:00Z') }]; // 10:00 a 10:30
    expect(hours(availableSlots(base({ busy })))).toEqual(['09:00', '10:30', '11:00']);
  });

  it('respeta la anticipación mínima y el máximo de días', () => {
    expect(hours(availableSlots(base({ now: monday8 })))).toEqual(['10:00', '10:30', '11:00']);
    expect(availableSlots(base({ now: new Date('2026-11-01T12:00:00Z') }))).toEqual([]);
  });

  it('solo usa las ventanas del día de la semana y une las repetidas', () => {
    const windows = [
      { dayOfWeek: 1, startTime: '09:00', endTime: '10:00', slotMinutes: 30 },
      { dayOfWeek: 1, startTime: '09:00', endTime: '10:00', slotMinutes: 60 },
      { dayOfWeek: 2, startTime: '14:00', endTime: '15:00', slotMinutes: 30 },
    ];
    expect(hours(availableSlots(base({ windows, durationMin: 30, to: '2026-12-22' })))).toEqual(['09:00', '09:30', '14:00', '14:30']);
  });

  it('no ofrece nada si la duración no cabe', () => {
    expect(availableSlots(base({ durationMin: 240 }))).toEqual([]);
  });
});

describe('horario por profesional (D146)', () => {
  // El ejemplo de Saul: de 8 a. m. a 5 p. m., citas de 1 hora, almuerzo de 12 a 1.
  const schedule = {
    windows: [
      { dayOfWeek: 1, startTime: '08:00', endTime: '17:00', slotMinutes: 30 },
      { dayOfWeek: 6, startTime: '08:00', endTime: '12:00', slotMinutes: 30 },
    ],
    appointmentMinutes: 60,
    lunch: { startTime: '12:00', endTime: '13:00' },
  };

  it('quita el almuerzo y pone el paso de la duración', () => {
    expect(scheduleWindows(schedule)).toEqual([
      { dayOfWeek: 1, startTime: '08:00', endTime: '12:00', slotMinutes: 60 },
      { dayOfWeek: 1, startTime: '13:00', endTime: '17:00', slotMinutes: 60 },
      { dayOfWeek: 6, startTime: '08:00', endTime: '12:00', slotMinutes: 60 },
    ]);
  });

  it('ofrece citas de 8 a 9, de 9 a 10… sin la hora de almuerzo', () => {
    const slots = availableSlots(base({ windows: scheduleWindows(schedule), durationMin: 60 }));
    expect(hours(slots)).toEqual(['08:00', '09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00']);
    expect(hours(slots.map((s) => ({ startsAt: s.endsAt })))).toEqual(['09:00', '10:00', '11:00', '12:00', '14:00', '15:00', '16:00', '17:00']);
  });

  it('vuelve a empezar al terminar un almuerzo que no cae en punto', () => {
    const odd = { ...schedule, lunch: { startTime: '12:30', endTime: '13:30' } };
    expect(hours(availableSlots(base({ windows: scheduleWindows(odd), durationMin: 60 })))).toEqual([
      '08:00',
      '09:00',
      '10:00',
      '11:00',
      '13:30',
      '14:30',
      '15:30',
    ]);
  });

  it('salta las horas ocupadas y respeta citas de 45 minutos', () => {
    const busy = [{ startsAt: new Date('2026-12-21T15:00:00Z'), endsAt: new Date('2026-12-21T16:00:00Z') }]; // 9:00 a 10:00
    const s45 = { ...schedule, appointmentMinutes: 45 };
    expect(hours(availableSlots(base({ windows: scheduleWindows(s45), durationMin: 45, busy })))).toEqual([
      '08:00',
      '10:15',
      '11:00',
      '13:00',
      '13:45',
      '14:30',
      '15:15',
      '16:00',
    ]);
  });

  it('sin duración ni almuerzo deja las ventanas como estaban', () => {
    const old = { windows: schedule.windows, appointmentMinutes: null, lunch: null };
    expect(scheduleWindows(old)).toEqual(schedule.windows);
  });

  it('la vista previa del día pone el almuerzo en su lugar', () => {
    const blocks = dayBlocks(schedule, 1, 60);
    expect(blocks.map((b) => `${b.startTime}-${b.endTime}${b.kind === 'lunch' ? ' almuerzo' : ''}`)).toEqual([
      '08:00-09:00',
      '09:00-10:00',
      '10:00-11:00',
      '11:00-12:00',
      '12:00-13:00 almuerzo',
      '13:00-14:00',
      '14:00-15:00',
      '15:00-16:00',
      '16:00-17:00',
    ]);
    // El sábado sale antes del almuerzo y un día sin horario queda vacío.
    expect(dayBlocks(schedule, 6, 60).some((b) => b.kind === 'lunch')).toBe(false);
    expect(dayBlocks(schedule, 2, 60)).toEqual([]);
  });

  it('hoy a las 3:26 p. m. ofrece la cita de 4 sin anticipación, y nada con 2 horas (D150)', () => {
    // Lunes 21 dic, 3:26 p. m. en Costa Rica (21:26 UTC).
    const now = new Date('2026-12-21T21:26:00Z');
    const today = { windows: scheduleWindows(schedule), durationMin: 60, now };
    expect(hours(availableSlots(base({ ...today, minNoticeHours: 0 })))).toEqual(['16:00']);
    expect(availableSlots(base({ ...today, minNoticeHours: 2 }))).toEqual([]);
    // Un espacio que ya empezó no se ofrece.
    expect(hours(availableSlots(base({ ...today, now: new Date('2026-12-21T22:00:01Z'), minNoticeHours: 0 })))).toEqual([]);
  });

  it('la duración de la persona manda sobre la del servicio', () => {
    expect(bookingDuration(60, 30)).toBe(60);
    expect(bookingDuration(null, 30)).toBe(30);
    expect(bookingDuration(null, null)).toBe(APPOINTMENT_RULES.defaultDurationMin);
  });

  it('valida el almuerzo y que cada horario alcance para una cita', () => {
    const day = { dayOfWeek: 1, startTime: '08:00', endTime: '17:00' };
    expect(availabilityInputSchema.safeParse({ windows: [day], lunch: { startTime: '13:00', endTime: '12:00' } }).success).toBe(false);
    const short = availabilityInputSchema.safeParse({ windows: [{ dayOfWeek: 2, startTime: '08:00', endTime: '08:30' }], appointmentMinutes: 60 });
    expect(short.success).toBe(false);
    expect(short.error!.issues[0]!.path).toEqual(['windows', 0, 'endTime']);
    const ok = availabilityInputSchema.parse({ windows: [day], appointmentMinutes: 60, lunch: { startTime: '12:00', endTime: '13:00' } });
    expect(ok).toMatchObject({ appointmentMinutes: 60, lunch: { startTime: '12:00', endTime: '13:00' } });
    expect(availabilityInputSchema.parse({ windows: [day] }).appointmentMinutes).toBeUndefined();
  });
});

describe('formatAppointmentWhen', () => {
  it('da el día y la hora en la zona de la organización', () => {
    const text = formatAppointmentWhen('2026-12-21T15:00:00Z', TZ);
    expect(text).toContain('lunes');
    expect(text).toContain('21 de diciembre');
    expect(text).toMatch(/9:00/);
  });
});

describe('esquemas de citas', () => {
  it('rechaza horarios que se traslapan el mismo día', () => {
    const r = availabilityInputSchema.safeParse({
      windows: [
        { dayOfWeek: 1, startTime: '08:00', endTime: '12:00' },
        { dayOfWeek: 1, startTime: '11:00', endTime: '13:00' },
        { dayOfWeek: 2, startTime: '11:00', endTime: '13:00' },
      ],
    });
    expect(r.success).toBe(false);
    expect(r.error!.issues[0]!.path).toEqual(['windows', 1, 'startTime']);
  });

  it('rechaza una ventana que termina antes de empezar y pone el paso por defecto', () => {
    expect(availabilityInputSchema.safeParse({ windows: [{ dayOfWeek: 3, startTime: '12:00', endTime: '08:00' }] }).success).toBe(false);
    const ok = availabilityInputSchema.parse({ windows: [{ dayOfWeek: 3, startTime: '08:00', endTime: '12:00' }] });
    expect(ok.windows[0]!.slotMinutes).toBe(30);
  });

  it('limpia los datos de un servicio', () => {
    const s = serviceInputSchema.parse({ name: ' Control ', currency: 'crc', price: 15000.456, description: '' });
    expect(s).toMatchObject({ name: 'Control', currency: 'CRC', price: 15000.46, description: null, isVisible: true });
    expect(serviceInputSchema.safeParse({ name: 'X', currency: 'colones' }).success).toBe(false);
  });

  it('exige https en el enlace de la cita en línea', () => {
    const base = { clientId: '0190d1a3-7c1e-7a00-8000-000000000001', membershipId: '0190d1a3-7c1e-7a00-8000-000000000002', startsAt: '2026-12-21T15:00:00.000Z' };
    expect(appointmentCreateSchema.safeParse({ ...base, meetingUrl: 'http://meet.example.com/x' }).success).toBe(false);
    expect(appointmentCreateSchema.parse({ ...base, meetingUrl: '' }).meetingUrl).toBeNull();
    expect(appointmentCreateSchema.parse(base).mode).toBe('in_person');
  });

  it('acota los rangos de la agenda y de los espacios', () => {
    expect(agendaQuerySchema.safeParse({ from: '2026-12-01', to: '2026-12-31' }).success).toBe(true);
    expect(agendaQuerySchema.safeParse({ from: '2026-12-01', to: '2027-01-31' }).success).toBe(false);
    expect(agendaQuerySchema.parse({ from: '2026-12-01', to: '2026-12-07' }).membershipIds).toEqual([]);
    expect(agendaQuerySchema.safeParse({ from: '2026-12-01', to: '2026-12-07', membershipIds: 'no-es-un-id' }).success).toBe(false);
    expect(slotsQuerySchema.safeParse({ membershipId: '0190d1a3-7c1e-7a00-8000-000000000002', from: '2026-12-01', to: '2026-12-31' }).success).toBe(true);
    expect(slotsQuerySchema.safeParse({ membershipId: '0190d1a3-7c1e-7a00-8000-000000000002', from: '2026-12-01', to: '2027-01-02' }).success).toBe(false);
  });

  it('las reglas del portal son las propuestas', () => {
    expect(APPOINTMENT_RULES).toMatchObject({ minNoticeHours: 0, maxDaysAhead: 30, clientCancelHours: 24, reminderHours: 24 });
  });
});
