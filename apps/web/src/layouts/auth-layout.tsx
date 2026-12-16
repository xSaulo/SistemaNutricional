import type { ReactNode } from 'react';
import { OrganizationLogo, useOrganization } from '@/features/organization/organization';

/** Marco de las pantallas de acceso, con la marca de la organización. */
export function AuthLayout({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  const org = useOrganization();
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-muted px-4 py-10">
      <div className="w-full max-w-sm space-y-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <OrganizationLogo />
          <p className="text-sm font-medium text-muted-foreground">{org.branding.displayName ?? org.name}</p>
        </div>
        <div className="rounded-lg border bg-card p-6 shadow-sm">
          <h1 className="text-xl font-semibold">{title}</h1>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </main>
  );
}
