/**
 * Demo sin servidor: el reloj del navegador se corre al día en que se grabaron
 * los datos (DEMO_DAY, en la hora de Costa Rica), conservando la hora actual.
 * Así «hoy», la semana y los meses calzan con lo grabado.
 */
export const DEMO_DAY = '2026-12-27';

const Real = Date;
const CR_OFFSET_MS = 6 * 3600_000; // UTC-6, sin horario de verano.

function crDayStart(ms: number): number {
  const local = ms - CR_OFFSET_MS;
  return local - (((local % 86_400_000) + 86_400_000) % 86_400_000) + CR_OFFSET_MS;
}

const base = Real.parse(`${DEMO_DAY}T00:00:00-06:00`);
const offset = crDayStart(Real.now()) - base;

class DemoDate extends Real {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(Real.now() - offset);
    else super(...(args as [number]));
  }
  static override now(): number {
    return Real.now() - offset;
  }
}

if (offset !== 0) (globalThis as { Date: DateConstructor }).Date = DemoDate as unknown as DateConstructor;
