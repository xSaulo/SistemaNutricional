import { z } from 'zod';

const email = z
  .string({ error: 'Escribí tu correo.' })
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: 'El correo no es válido.' }));

/** Contraseña nueva: mínimo 10 caracteres, con letras y números. */
export const newPasswordSchema = z
  .string({ error: 'Escribí una contraseña.' })
  .min(10, { error: 'La contraseña debe tener al menos 10 caracteres.' })
  .max(200, { error: 'La contraseña es demasiado larga.' })
  .regex(/[A-Za-zÁÉÍÓÚáéíóúÑñ]/, { error: 'La contraseña debe tener al menos una letra.' })
  .regex(/\d/, { error: 'La contraseña debe tener al menos un número.' });

export const loginSchema = z.object({
  email,
  password: z.string({ error: 'Escribí tu contraseña.' }).min(1, { error: 'Escribí tu contraseña.' }).max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({ email });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: newPasswordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

/** Con qué perfil entra la persona a esta organización. */
export const sessionKindSchema = z.enum(['member', 'client']);
export type SessionKind = z.infer<typeof sessionKindSchema>;

export const switchProfileSchema = z.object({ kind: sessionKindSchema });
export type SwitchProfileInput = z.infer<typeof switchProfileSchema>;
