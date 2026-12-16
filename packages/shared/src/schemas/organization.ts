import { z } from 'zod';

export const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, { error: 'Usá un color en formato #RRGGBB.' });

export const organizationStatusSchema = z.enum(['trial', 'active', 'past_due', 'suspended', 'cancelled', 'archived']);
export type OrganizationStatus = z.infer<typeof organizationStatusSchema>;

/** Marca pública de una organización (se muestra antes de iniciar sesión). */
export interface PublicBranding {
  displayName: string | null;
  logoUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
  accentColor: string | null;
  fontFamily: string | null;
}

export interface PublicOrganization {
  id: string;
  slug: string;
  name: string;
  status: OrganizationStatus;
  branding: PublicBranding;
}

/** Estados en los que la organización puede usar el sistema. */
export const ORGANIZATION_ACCESS_STATUSES: readonly OrganizationStatus[] = ['trial', 'active', 'past_due'];

/** ¿Puede la organización usar el sistema ahora? Una prueba vencida no puede. */
export function organizationAccess(
  status: OrganizationStatus,
  trialEndsAt: Date | string | null,
  now: Date = new Date(),
): 'ok' | 'suspended' | 'trial_expired' {
  if (!ORGANIZATION_ACCESS_STATUSES.includes(status)) return 'suspended';
  if (status === 'trial' && trialEndsAt && new Date(trialEndsAt).getTime() <= now.getTime()) return 'trial_expired';
  return 'ok';
}

/** Días que le quedan a la prueba (redondeado hacia arriba; 0 si ya venció). */
export function trialDaysLeft(trialEndsAt: Date | string | null, now: Date = new Date()): number | null {
  if (!trialEndsAt) return null;
  const ms = new Date(trialEndsAt).getTime() - now.getTime();
  return ms <= 0 ? 0 : Math.ceil(ms / 86_400_000);
}
