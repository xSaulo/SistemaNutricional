import type { PublicOrganization } from '@sn/shared';
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { api, ApiError } from '@/lib/api';
import { applyBranding } from '@/lib/branding';
import { OrganizationNotFound } from '@/pages/organization-not-found';
import { FullPageMessage } from '@/components/full-page-message';

const OrganizationContext = createContext<PublicOrganization | null>(null);

/** Carga la organización del subdominio, aplica su marca y la deja disponible. */
export function OrganizationProvider({ children }: { children: ReactNode }) {
  const query = useQuery({
    queryKey: ['public-organization'],
    queryFn: () => api<PublicOrganization>('/public/organization'),
    staleTime: 5 * 60_000,
    retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 2,
  });

  useEffect(() => {
    if (query.data) applyBranding(query.data.branding, query.data.name);
  }, [query.data]);

  if (query.isPending) return <FullPageMessage title="Cargando…" />;
  if (query.error instanceof ApiError && query.error.status === 404) return <OrganizationNotFound />;
  if (query.error) return <FullPageMessage title="No pudimos cargar la página" description={query.error.message} />;
  return <OrganizationContext.Provider value={query.data}>{children}</OrganizationContext.Provider>;
}

export function useOrganization(): PublicOrganization {
  const org = useContext(OrganizationContext);
  if (!org) throw new Error('useOrganization fuera de OrganizationProvider');
  return org;
}

/** Logo de la organización o, si no tiene, sus iniciales sobre el color de la marca. */
export function OrganizationLogo({ className = 'size-12' }: { className?: string }) {
  const org = useOrganization();
  const name = org.branding.displayName ?? org.name;
  if (org.branding.logoUrl) return <img src={org.branding.logoUrl} alt={name} className={`${className} rounded-lg object-contain`} />;
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return (
    <div aria-hidden className={`${className} grid place-items-center rounded-lg bg-primary font-semibold text-primary-foreground`}>
      {initials}
    </div>
  );
}
