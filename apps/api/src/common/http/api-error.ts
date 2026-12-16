import { HttpException, HttpStatus } from '@nestjs/common';
import { ApiErrorBody, ERROR_CODES, ErrorCode } from '@sn/shared';

/** Error con código estable y mensaje en español para la persona usuaria. */
export class ApiError extends HttpException {
  constructor(status: HttpStatus, code: ErrorCode, message: string, fields?: Record<string, string>) {
    const body: ApiErrorBody = { error: { code, message, ...(fields ? { fields } : {}) } };
    super(body, status);
  }

  static unauthenticated(message = 'Tu sesión venció. Volvé a ingresar.'): ApiError {
    return new ApiError(HttpStatus.UNAUTHORIZED, ERROR_CODES.UNAUTHENTICATED, message);
  }

  static forbidden(message = 'No tenés permiso para hacer esto.'): ApiError {
    return new ApiError(HttpStatus.FORBIDDEN, ERROR_CODES.FORBIDDEN, message);
  }

  static notFound(message = 'No encontramos lo que buscás.'): ApiError {
    return new ApiError(HttpStatus.NOT_FOUND, ERROR_CODES.NOT_FOUND, message);
  }
}
