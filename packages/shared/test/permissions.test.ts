import { describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS, BASE_ROLES, isPermission } from '../src/permissions';
import { loginSchema, newPasswordSchema } from '../src/schemas/auth';

describe('catálogo de permisos', () => {
  it('los roles base solo usan permisos del catálogo', () => {
    for (const role of BASE_ROLES) {
      for (const p of role.permissions) expect(isPermission(p)).toBe(true);
    }
  });

  it('el dueño tiene todos los permisos', () => {
    const owner = BASE_ROLES.find((r) => r.key === 'owner');
    expect(owner?.permissions).toEqual(ALL_PERMISSIONS);
  });

  it('el asistente no ve datos clínicos', () => {
    const assistant = BASE_ROLES.find((r) => r.key === 'assistant');
    expect(assistant?.permissions).not.toContain('records.read');
    expect(assistant?.permissions).not.toContain('measurements.read');
  });
});

describe('esquemas de acceso', () => {
  it('normaliza el correo', () => {
    expect(loginSchema.parse({ email: '  Ana@Clinica.COM ', password: 'x' }).email).toBe('ana@clinica.com');
  });

  it('rechaza contraseñas débiles con mensaje en español', () => {
    const r = newPasswordSchema.safeParse('corta1');
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toMatch(/al menos 10 caracteres/);
    expect(newPasswordSchema.safeParse('sololetrassinnumero').success).toBe(false);
    expect(newPasswordSchema.safeParse('Segura12345').success).toBe(true);
  });
});
