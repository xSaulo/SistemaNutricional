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
  return null;
}
