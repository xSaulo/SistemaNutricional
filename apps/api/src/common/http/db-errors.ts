import { HttpStatus } from '@nestjs/common';
import { ERROR_CODES } from '@sn/shared';
import { ApiError } from './api-error';

interface PgError {
  code?: string;
  message?: string;
  detail?: string;
  constraint?: string;
}

/** El error de Postgres detrás de un error de Drizzle (que lo envuelve en "cause"). */
export function pgErrorOf(err: unknown): PgError | null {
  let current: unknown = err;
  for (let i = 0; i < 3 && current; i += 1) {
    if (typeof current === 'object' && current !== null && typeof (current as PgError).code === 'string' && /^[0-9A-Z]{5}$/.test((current as PgError).code!)) {
      return current as PgError;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  const pg = pgErrorOf(err);
  return pg?.code === '23505' && (!constraint || pg.constraint === constraint);
}

const LIMIT_MESSAGES: Record<string, string> = {
  max_professionals: 'Llegaste al máximo de profesionales de tu plan. Desactivá a alguien o escribinos para ampliar el plan.',
  max_active_clients: 'Llegaste al máximo de clientes activos de tu plan. Archivá o da de alta a alguien, o escribinos para ampliar el plan.',
};

/** Traduce errores conocidos de la base a errores para la persona usuaria; null si no es uno conocido. */
export function apiErrorFromDb(err: unknown): ApiError | null {
  const pg = pgErrorOf(err);
  if (!pg) return null;
  if (pg.code === 'P0001' && pg.message === 'plan_limit') {
    return new ApiError(
      HttpStatus.CONFLICT,
      ERROR_CODES.PLAN_LIMIT_REACHED,
      LIMIT_MESSAGES[pg.detail ?? ''] ?? 'Llegaste a un límite de tu plan.',
    );
  }
  if (pg.code === '23P01' && pg.constraint === 'appointments_no_overlap') {
    return new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Esa persona ya tiene una cita confirmada que se traslapa con ese horario.');
  }
  if (pg.code === '23505') {
    return new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Ya existe un registro con esos datos.');
  }
  // Llave foránea: lo elegido ya no existe, o lo que se quiere borrar se sigue usando.
  if (pg.code === '23503') {
    return new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Uno de los datos elegidos ya no existe o se sigue usando en otro lado.');
  }
  // CHECK, NOT NULL y textos que no se pueden leer como número, fecha o id.
  if (['23514', '23502', '22P02', '22007', '22008', '22003', '22001'].includes(pg.code ?? '')) {
    return new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Revisá los datos enviados.');
  }
  return null;
}

/**
 * Resumen de un error que se puede registrar sin datos personales. Los errores
 * de Drizzle traen en el mensaje la consulta y sus parámetros (pueden ser datos
 * de salud, correos o textos de avisos), así que de la base solo se registra el
 * código, la restricción y la tabla. De los demás, el nombre y el mensaje sin
 * parámetros, recortado.
 */
export function safeErrorSummary(err: unknown): string {
  const pg = pgErrorOf(err) as (PgError & { table?: string }) | null;
  if (pg) {
    const where = [pg.table && `tabla ${pg.table}`, pg.constraint && `restricción ${pg.constraint}`].filter(Boolean).join(', ');
    return `Error de la base ${pg.code}${where ? ` (${where})` : ''}`;
  }
  if (err instanceof Error) {
    const message = (err.message.split(/\nparams:/)[0] ?? '').replace(/^Failed query: [\s\S]*/, 'Falló una consulta');
    return `${err.name}: ${message.slice(0, 200)}`;
  }
  return 'Error sin detalle';
}

/** Las líneas del stack sin la primera (que repite el mensaje). */
export function safeStack(err: unknown): string {
  if (!(err instanceof Error) || !err.stack) return '';
  return err.stack.split('\n').filter((l) => /^\s+at /.test(l)).slice(0, 8).join('\n');
}
