import { z } from 'zod';

export const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, { error: 'Usá un color en formato #RRGGBB.' });

export const organizationStatusSchema = z.enum(['trial', 'active', 'past_due', 'suspended', 'cancelled', 'archived']);
export type OrganizationStatus = z.infer<typeof organizationStatusSchema>;

/** Marca pública de una organización (se muestra antes de iniciar sesión). */
export interface PublicBranding {
  displayName: string | null;
  logoUrl: string | null;
}

export interface PublicOrganization {
  id: string;
  slug: string;
  name: string;
  status: OrganizationStatus;
  branding: PublicBranding;
}

/**
 * Estados en los que la organización puede usar el sistema. Desde D139 una
 * organización nueva queda activa y solo el proveedor la suspende; `trial` y
 * `past_due` ya no se asignan, pero una fila vieja con esos estados sigue
 * entrando (la prueba ya no vence).
 */
export const ORGANIZATION_ACCESS_STATUSES: readonly OrganizationStatus[] = ['active', 'trial', 'past_due'];

/** ¿Puede la organización usar el sistema ahora? */
export function organizationAccess(status: OrganizationStatus): 'ok' | 'suspended' {
  return ORGANIZATION_ACCESS_STATUSES.includes(status) ? 'ok' : 'suspended';
}
