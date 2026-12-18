import type { ReactNode } from 'react';
import { OrganizationLogo, useOrganization } from '@/features/organization/organization';

/** Línea de pulso de la marca, en lima sobre el fondo oscuro. */
function Pulse({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 600 120" preserveAspectRatio="none" className={className}>
      <path
        d="M0 80 H200 L230 80 L250 30 L275 110 L300 55 L320 80 H600"
        fill="none"
        stroke="currentColor"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Marco de las pantallas de acceso: panel oscuro con la marca y el formulario al lado (D138). */
export function AuthLayout({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  const org = useOrganization();
  const name = org.branding.displayName ?? org.name;
  return (
    <div className="flex min-h-dvh flex-col bg-background lg:flex-row">
      <aside className="relative overflow-hidden bg-ink px-6 py-6 text-ink-foreground lg:flex lg:w-[44%] lg:flex-col lg:gap-10 lg:p-12">
        <div className="flex items-center gap-3">
          <OrganizationLogo className="size-10" />
          <p className="truncate font-display text-lg font-extrabold">{name}</p>
        </div>
        <div className="relative z-10 hidden max-w-md space-y-4 lg:my-auto lg:block">
          <p className="font-display text-5xl font-extrabold leading-[1.02] tracking-tight text-balance">Tu plan, tu día y tu avance en un solo lugar.</p>
          <p className="text-lg text-ink-muted">Nutrición y entrenamiento con seguimiento de cada semana.</p>
        </div>
        <Pulse className="pointer-events-none absolute -right-16 hidden max-w-none text-accent opacity-30 lg:bottom-10 lg:block lg:h-32 lg:w-[48rem]" />
      </aside>
      <main className="flex flex-1 items-start justify-center px-4 py-8 sm:py-12 lg:items-center lg:px-8">
        <div className="w-full max-w-sm">
          <h1 className="font-display text-3xl font-extrabold tracking-tight">{title}</h1>
          {description && <p className="mt-2 text-muted-foreground">{description}</p>}
          <div className="mt-7">{children}</div>
        </div>
      </main>
    </div>
  );
}
