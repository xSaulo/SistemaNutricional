import { describe, expect, it } from 'vitest';
import { buildConsultationLog, consultationInputSchema, consultationLinksQuerySchema, consultationLogEvent, consultationUpdateSchema } from '../src';

const at = (m: number) => new Date(Date.UTC(2026, 11, 28, 22, m)).toISOString();

describe('bitácora de la consulta (D157)', () => {
  it('nombra lo que se hizo sin valores', () => {
    expect(consultationLogEvent({ entityType: 'consultations', action: 'insert', changes: null })?.label).toBe('Inició la consulta');
    expect(consultationLogEvent({ entityType: 'consultations', action: 'update', changes: { closed_at: [null, '2026-12-28'] } })?.label).toBe('Finalizó la consulta');
    expect(consultationLogEvent({ entityType: 'consultations', action: 'update', changes: { notes: ['a', 'b'] } })?.label).toBe('Anotó en la consulta');
    expect(consultationLogEvent({ entityType: 'meal_plans', action: 'update', changes: { status: ['draft', 'active'] } })?.label).toBe('Publicó el plan alimenticio');
    expect(consultationLogEvent({ entityType: 'meal_plans', action: 'update', changes: { status: ['active', 'archived'] } })).toBeNull();
    expect(consultationLogEvent({ entityType: 'training_routines', action: 'update', changes: { status: ['draft', 'active'] } })?.label).toBe('Publicó la rutina');
    expect(consultationLogEvent({ entityType: 'clients', action: 'update', changes: { status: ['prospect', 'active'] } })?.label).toBe('Pasó a cliente activo');
    expect(consultationLogEvent({ entityType: 'measurement_values', action: 'insert', changes: null })).toBeNull();
  });

  it('no cuenta el recordatorio que manda el trabajador', () => {
    expect(consultationLogEvent({ entityType: 'appointments', action: 'update', changes: { reminded_at: [null, 'x'] } })).toBeNull();
    expect(consultationLogEvent({ entityType: 'appointments', action: 'update', changes: { status: ['confirmed', 'completed'] } })?.label).toBe('Marcó la cita como atendida');
    expect(consultationLogEvent({ entityType: 'appointments', action: 'insert', changes: null })?.label).toBe('Agendó una cita');
  });

  it('junta lo repetido seguido y arma el resumen', () => {
    const ana = 'Ana Duarte';
    const { log, summary } = buildConsultationLog([
      { at: at(0), actorName: ana, entityType: 'consultations', action: 'insert', changes: null },
      { at: at(5), actorName: ana, entityType: 'measurement_sessions', action: 'insert', changes: null },
      { at: at(10), actorName: ana, entityType: 'meal_plans', action: 'update', changes: { notes: ['', 'x'] } },
      { at: at(11), actorName: ana, entityType: 'meal_plans', action: 'update', changes: { notes: ['x', 'y'] } },
      { at: at(12), actorName: ana, entityType: 'meal_plans', action: 'update', changes: { status: ['draft', 'active'] } },
      { at: at(13), actorName: ana, entityType: 'client_medications', action: 'insert', changes: null },
      { at: at(14), actorName: ana, entityType: 'appointments', action: 'insert', changes: null },
      { at: at(15), actorName: ana, entityType: 'measurement_values', action: 'insert', changes: null },
    ]);
    expect(log.map((l) => [l.label, l.times])).toEqual([
      ['Inició la consulta', 1],
      ['Registró mediciones', 1],
      ['Editó el plan alimenticio', 2],
      ['Publicó el plan alimenticio', 1],
      ['Agregó un medicamento o suplemento', 1],
      ['Agendó una cita', 1],
    ]);
    expect(summary).toEqual({ measurements: 1, mealPlanPublished: true, routinePublished: false, recordChanges: 1, appointmentsBooked: 1 });
  });

  it('la cita se pone al crear y no se cambia después', () => {
    const id = '0194a3b0-0000-7000-8000-000000000001';
    expect(consultationInputSchema.parse({ occurredAt: at(0), appointmentId: id }).appointmentId).toBe(id);
    expect('appointmentId' in consultationUpdateSchema.shape).toBe(false);
    expect(consultationLinksQuerySchema.parse({ appointmentIds: `${id},${id}` }).appointmentIds).toEqual([id]);
    expect(consultationLinksQuerySchema.safeParse({ appointmentIds: 'x' }).success).toBe(false);
  });
});
