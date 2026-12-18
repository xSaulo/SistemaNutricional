import { CalendarCheck, ChartLine, CircleCheck, MessageCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { OrganizationLogo, useOrganization } from '@/features/organization/organization';

const POINTS = [
  { icon: CircleCheck, text: 'Tu plan y tu checklist de cada día' },
  { icon: ChartLine, text: 'Tus medidas y tu avance en gráficos' },
  { icon: CalendarCheck, text: 'Citas y cuestionario de cada semana' },
  { icon: MessageCircle, text: 'Chat directo con tu equipo' },
];

/** Marco de las pantallas de acceso (D141): panel verde claro con la marca y el formulario en blanco. */
export function AuthLayout({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  const org = useOrganization();
  const name = org.branding.displayName ?? org.name;
  return (
    <div className="flex min-h-dvh flex-col bg-card lg:flex-row">
      <aside className="border-b bg-gradient-to-br from-secondary via-secondary to-background px-6 py-5 lg:flex lg:w-[44%] lg:flex-col lg:border-b-0 lg:border-r lg:p-12">
        <div className="flex items-center gap-3">
          <OrganizationLogo className="size-10 text-sm" />
          <p className="truncate text-lg font-semibold">{name}</p>
        </div>
        <div className="hidden max-w-md space-y-6 lg:my-auto lg:block">
          <p className="text-4xl font-bold leading-tight tracking-tight text-balance">
            Tu plan, tu día y tu avance <span className="text-primary">en un solo lugar.</span>
          </p>
          <ul className="space-y-3">
            {POINTS.map((p) => (
              <li key={p.text} className="flex items-center gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-card text-primary shadow-sm">
                  <p.icon aria-hidden className="size-[18px]" />
                </span>
                <span className="text-muted-foreground">{p.text}</span>
              </li>
            ))}
          </ul>
        </div>
      </aside>
      <main className="flex flex-1 items-start justify-center px-4 py-8 sm:py-12 lg:items-center lg:px-8">
        <div className="w-full max-w-sm">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
          {description && <p className="mt-2 text-muted-foreground">{description}</p>}
          <div className="mt-7">{children}</div>
        </div>
      </main>
    </div>
  );
}
