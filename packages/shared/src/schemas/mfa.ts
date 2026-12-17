import { z } from 'zod';
import type { SessionInfo } from './session';

/** Reglas del segundo factor (D102 a D105). */
export const MFA_RULES = {
  /** Códigos de recuperación que se entregan al activarlo. */
  recoveryCodes: 10,
  /** Minutos que dura el paso entre la contraseña y el código. */
  challengeMinutes: 10,
} as const;

/**
 * Respuesta de ingresar cuando falta el segundo factor: `verify` pide el código
 * de la app; `setup` pide configurarlo antes, porque la organización lo exige.
 */
export interface MfaChallenge {
  mfa: 'verify' | 'setup';
  challenge: string;
}
export type LoginResult = SessionInfo | MfaChallenge;

export function isMfaChallenge(r: LoginResult): r is MfaChallenge {
  return 'mfa' in r && 'challenge' in r;
}

/** Código de la app (6 dígitos) o de recuperación (xxxxx-xxxxx); se aceptan espacios. */
export const mfaCodeSchema = z
  .string({ error: 'Escribí el código.' })
  .transform((v) => v.trim().toLowerCase().replace(/\s+/g, ''))
  .pipe(
    z
      .string()
      .min(1, { error: 'Escribí el código.' })
      .regex(/^(\d{6}|[a-z0-9]{5}-?[a-z0-9]{5})$/, { error: 'El código tiene 6 números, o 10 letras y números si es de recuperación.' }),
  );

const challenge = z.string().min(20).max(200);

export const mfaVerifySchema = z.object({ challenge, code: mfaCodeSchema });
export type MfaVerifyInput = z.infer<typeof mfaVerifySchema>;

export const mfaSetupSchema = z.object({ challenge });
export type MfaSetupInput = z.infer<typeof mfaSetupSchema>;

export const mfaSetupConfirmSchema = z.object({ challenge, code: mfaCodeSchema });
export type MfaSetupConfirmInput = z.infer<typeof mfaSetupConfirmSchema>;

/** Confirmar o pedir códigos nuevos: solo el código de la app. */
export const mfaCodeInputSchema = z.object({ code: mfaCodeSchema });
export type MfaCodeInput = z.infer<typeof mfaCodeInputSchema>;

export const mfaDisableSchema = z.object({
  password: z.string({ error: 'Escribí tu contraseña.' }).min(1, { error: 'Escribí tu contraseña.' }).max(200),
  code: mfaCodeSchema,
});
export type MfaDisableInput = z.infer<typeof mfaDisableSchema>;

export interface MfaStatus {
  enabled: boolean;
  confirmedAt: string | null;
  recoveryCodesLeft: number;
  /** La organización lo exige y la persona entra como parte del equipo: no se puede desactivar. */
  required: boolean;
}

export interface MfaEnrollment {
  secret: string;
  otpauthUrl: string;
}

export interface MfaRecoveryCodes {
  recoveryCodes: string[];
}

export interface MfaSetupResult extends MfaRecoveryCodes {
  session: SessionInfo;
}

export const organizationSecuritySchema = z.object({ requireMemberMfa: z.boolean() });
export type OrganizationSecurity = z.infer<typeof organizationSecuritySchema>;
/** Lo que ve el dueño: la opción y cuántas personas del equipo todavía no lo tienen. */
export interface OrganizationSecurityInfo extends OrganizationSecurity {
  membersWithoutMfa: number;
}
