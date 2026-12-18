import { describe, expect, it } from 'vitest';
import { BASE_ROLES, leadInputSchema, siteInputSchema, splitFullName } from '../src';

describe('sitio público', () => {
  it('solo acepta enlaces https sin usuario ni contraseña', () => {
    const ok = siteInputSchema.safeParse({ socialLinks: { instagram: 'https://instagram.com/clinica', website: '' } });
    expect(ok.success).toBe(true);
    expect(ok.data?.socialLinks).toEqual({ instagram: 'https://instagram.com/clinica' });
    for (const bad of ['http://instagram.com/x', 'javascript:alert(1)', 'https://user:clave@sitio.test', 'instagram.com/x', 'https://sin-punto']) {
      expect(siteInputSchema.safeParse({ socialLinks: { website: bad } }).success, bad).toBe(false);
    }
  });

  it('ordena las secciones y quita las repetidas', () => {
    expect(siteInputSchema.parse({ sections: ['contact_form', 'services', 'contact_form'] }).sections).toEqual(['services', 'contact_form']);
    expect(siteInputSchema.parse({}).sections).toEqual(['services', 'contact_form']);
  });

  it('el formulario pide consentimiento y un correo o teléfono', () => {
    expect(leadInputSchema.safeParse({ fullName: 'Ana Pérez', email: 'ana@prueba.test' }).success).toBe(false);
    expect(leadInputSchema.safeParse({ fullName: 'Ana Pérez', consentContact: true }).success).toBe(false);
    expect(leadInputSchema.safeParse({ fullName: 'Ana Pérez', phone: 'llamame', consentContact: true }).success).toBe(false);
    const ok = leadInputSchema.parse({ fullName: ' Ana Pérez ', phone: '+506 8888-1111', serviceId: '', consentContact: true });
    expect(ok).toMatchObject({ fullName: 'Ana Pérez', email: null, phone: '+506 8888-1111', serviceId: null });
  });

  it('propone nombre y apellidos a partir del nombre completo', () => {
    expect(splitFullName('Ana')).toEqual({ firstName: 'Ana', lastName: '' });
    expect(splitFullName('Ana Pérez')).toEqual({ firstName: 'Ana', lastName: 'Pérez' });
    expect(splitFullName('Ana María Pérez Solís')).toEqual({ firstName: 'Ana María', lastName: 'Pérez Solís' });
  });

  it('las solicitudes las atienden el dueño, la nutricionista y la asistente', () => {
    const withLeads = BASE_ROLES.filter((r) => r.permissions.includes('leads.manage')).map((r) => r.key);
    expect(withLeads).toEqual(['owner', 'nutritionist', 'assistant']);
  });
});
