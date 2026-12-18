/** Códigos de error estables que la API devuelve y la web traduce o muestra. */
export const ERROR_CODES = {
  INVALID_CREDENTIALS: 'invalid_credentials',
  ACCOUNT_LOCKED: 'account_locked',
  ACCOUNT_DISABLED: 'account_disabled',
  NO_ACCESS_TO_ORGANIZATION: 'no_access_to_organization',
  ORGANIZATION_NOT_FOUND: 'organization_not_found',
  ORGANIZATION_SUSPENDED: 'organization_suspended',
  TRIAL_EXPIRED: 'trial_expired',
  UNAUTHENTICATED: 'unauthenticated',
  FORBIDDEN: 'forbidden',
  VALIDATION_FAILED: 'validation_failed',
  INVALID_TOKEN: 'invalid_token',
  TOO_MANY_REQUESTS: 'too_many_requests',
  NOT_FOUND: 'not_found',
  CONFLICT: 'conflict',
  PLAN_LIMIT_REACHED: 'plan_limit_reached',
  SIGNUP_CLOSED: 'signup_closed',
  AI_UNAVAILABLE: 'ai_unavailable',
  AI_FAILED: 'ai_failed',
  INTERNAL: 'internal_error',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

/** Forma de toda respuesta de error de la API. */
export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    fields?: Record<string, string>;
  };
}
