import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { ApiErrorBody, ERROR_CODES } from '@sn/shared';
import type { Request, Response } from 'express';
import { apiErrorFromDb, safeErrorSummary, safeStack } from './db-errors';

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  return typeof value === 'object' && value !== null && 'error' in value && typeof (value as ApiErrorBody).error?.code === 'string';
}

/**
 * Toda respuesta de error sale con la misma forma: { error: { code, message } }.
 * Los errores inesperados se registran sin el cuerpo de la petición (puede
 * traer datos de salud o contraseñas) y al usuario le llega un mensaje genérico.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errores');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();

    if (exception instanceof ThrottlerException) {
      res.status(HttpStatus.TOO_MANY_REQUESTS).json({
        error: { code: ERROR_CODES.TOO_MANY_REQUESTS, message: 'Demasiados intentos. Esperá un momento y probá de nuevo.' },
      } satisfies ApiErrorBody);
      return;
    }

    const fromDb = apiErrorFromDb(exception);
    if (fromDb) {
      res.status(fromDb.getStatus()).json(fromDb.getResponse());
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      if (isApiErrorBody(body)) {
        res.status(status).json(body);
        return;
      }
      const code =
        status === HttpStatus.NOT_FOUND
          ? ERROR_CODES.NOT_FOUND
          : status === HttpStatus.UNAUTHORIZED
            ? ERROR_CODES.UNAUTHENTICATED
            : status === HttpStatus.FORBIDDEN
              ? ERROR_CODES.FORBIDDEN
              : status === HttpStatus.BAD_REQUEST
                ? ERROR_CODES.VALIDATION_FAILED
                : ERROR_CODES.INTERNAL;
      const message =
        code === ERROR_CODES.NOT_FOUND
          ? 'No encontramos lo que buscás.'
          : code === ERROR_CODES.VALIDATION_FAILED
            ? 'Revisá los datos enviados.'
            : status >= 500
              ? 'Algo salió mal. Probá de nuevo en un momento.'
              : 'No se pudo completar la solicitud.';
      res.status(status).json({ error: { code, message } } satisfies ApiErrorBody);
      return;
    }

    // Nunca el mensaje crudo: en los errores de la base trae los parámetros de la consulta.
    this.logger.error(`${req.method} ${req.path} [${req.requestId ?? '-'}]: ${safeErrorSummary(exception)}\n${safeStack(exception)}`);
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      error: { code: ERROR_CODES.INTERNAL, message: 'Algo salió mal. Probá de nuevo en un momento.' },
    } satisfies ApiErrorBody);
  }
}
