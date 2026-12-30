import { describe, expect, it } from 'vitest';
import { apiErrorFromDb, safeErrorSummary } from '../src/common/http/db-errors';

/** Un error como el de Drizzle: la consulta y sus parámetros en el mensaje, el de Postgres en cause. */
function drizzleError(code: string, extra: Record<string, string> = {}) {
  const pg = Object.assign(new Error('violación'), { code, ...extra });
  return Object.assign(new Error('Failed query: insert into "client_conditions" ("name") values ($1)\nparams: Diabetes tipo 2,8355-9012'), {
    name: 'DrizzleQueryError',
    cause: pg,
  });
}

describe('errores de la base', () => {
  it('el registro no lleva los parámetros de la consulta', () => {
    const text = safeErrorSummary(drizzleError('23514', { table: 'client_conditions', constraint: 'client_conditions_name_check' }));
    expect(text).toBe('Error de la base 23514 (tabla client_conditions, restricción client_conditions_name_check)');
    expect(text).not.toMatch(/Diabetes|8355/);
  });

  it('un error de Drizzle sin el de Postgres tampoco muestra parámetros', () => {
    const err = Object.assign(new Error('Failed query: select 1\nparams: secreto'), { name: 'DrizzleQueryError' });
    expect(safeErrorSummary(err)).toBe('DrizzleQueryError: Falló una consulta');
    expect(safeErrorSummary(new Error('Conexión rechazada'))).toBe('Error: Conexión rechazada');
  });

  it('llaves foráneas, CHECK y textos mal formados no salen como error del servidor', () => {
    expect(apiErrorFromDb(drizzleError('23503'))?.getStatus()).toBe(409);
    for (const code of ['23514', '23502', '22P02', '22007']) expect(apiErrorFromDb(drizzleError(code))?.getStatus()).toBe(400);
    expect(apiErrorFromDb(drizzleError('40001'))).toBeNull();
  });
});
