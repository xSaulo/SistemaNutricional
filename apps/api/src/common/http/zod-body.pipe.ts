import { HttpStatus, PipeTransform } from '@nestjs/common';
import { ERROR_CODES } from '@sn/shared';
import type { ZodType } from 'zod';
import { ApiError } from './api-error';

/**
 * Valida el cuerpo con el mismo esquema Zod que usa el formulario de la web.
 * Uso: @Body(new ZodBody(loginSchema)) body: LoginInput
 */
export class ZodBody<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join('.') || '_';
      fields[key] ??= issue.message;
    }
    throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Revisá los datos marcados.', fields);
  }
}
