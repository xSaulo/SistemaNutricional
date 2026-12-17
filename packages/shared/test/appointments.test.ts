import { describe, expect, it } from 'vitest';
import {
  APPOINTMENT_RULES,
  agendaQuerySchema,
  appointmentCreateSchema,
  availabilityInputSchema,
  availableSlots,
  formatAppointmentWhen,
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
    expect(slotsQuerySchema.safeParse({ membershipId: '0190d1a3-7c1e-7a00-8000-000000000002', from: '2026-12-01', to: '2026-12-20' }).success).toBe(false);
  });

  it('las reglas del portal son las propuestas', () => {
    expect(APPOINTMENT_RULES).toMatchObject({ minNoticeHours: 2, maxDaysAhead: 30, clientCancelHours: 24, reminderHours: 24 });
  });
});
