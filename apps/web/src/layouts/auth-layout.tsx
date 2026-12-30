import { CalendarCheck, ChartLine, CircleCheck, MessageCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { OrganizationLogo, useOrganization } from '@/features/organization/organization';

const POINTS = [
  { icon: CircleCheck, text: 'Tu plan y tu checklist de cada día', tone: 'bg-accent-soft text-accent-soft-foreground' },
  { icon: ChartLine, text: 'Tus medidas y tu avance en gráficos', tone: 'bg-info-soft text-info-soft-foreground' },
  { icon: CalendarCheck, text: 'Citas y cuestionario de cada semana', tone: 'bg-violet-soft text-violet-soft-foreground' },
  { icon: MessageCircle, text: 'Chat directo con tu equipo', tone: 'bg-peach-soft text-peach-soft-foreground' },
];

/** Marco de las pantallas de acceso (D173): panel con degradado pastel y la marca, y el formulario en una tarjeta blanca. */
export function AuthLayout({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  const org = useOrganization();
  const name = org.branding.displayName ?? org.name;
  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <aside className="relative overflow-hidden border-b border-border/60 bg-linear-to-br from-accent-soft via-info-soft to-violet-soft px-6 py-5 lg:flex lg:w-[44%] lg:flex-col lg:border-b-0 lg:border-r lg:p-12">
        {/* Círculos de color detrás, solo de adorno. */}
        <span aria-hidden className="pointer-events-none absolute -right-24 -top-24 hidden size-80 rounded-full border-[28px] border-card/50 lg:block" />
        <span aria-hidden className="empty-float pointer-events-none absolute bottom-16 right-14 hidden size-24 rounded-full bg-peach-soft/80 lg:block" />
        <span aria-hidden className="pointer-events-none absolute bottom-40 right-40 hidden size-10 rounded-full bg-warning-soft lg:block" />
        <div className="relative flex items-center gap-3">
          <OrganizationLogo className="size-10 text-sm" />
          <p className="truncate text-lg font-bold tracking-tight">{name}</p>
        </div>
        <div className="relative hidden max-w-md space-y-7 lg:my-auto lg:block">
          <p className="text-4xl font-bold leading-tight tracking-tight text-balance">
            Tu plan, tu día y tu avance <span className="text-primary">en un solo lugar.</span>
          </p>
          <ul className="space-y-3">
            {POINTS.map((p) => (
              <li key={p.text} className="flex items-center gap-3">
                <span className={`grid size-10 shrink-0 place-items-center rounded-full shadow-soft ring-4 ring-card/70 ${p.tone}`}>
                  <p.icon aria-hidden className="size-[18px]" />
                </span>
                <span className="font-medium text-foreground/80">{p.text}</span>
              </li>
            ))}
          </ul>
        </div>
      </aside>
      <main className="flex flex-1 items-start justify-center px-4 py-8 sm:py-12 lg:items-center lg:px-8">
        <div className="w-full max-w-md rounded-3xl border border-border/70 bg-card/90 p-6 shadow-soft backdrop-blur sm:p-8">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
          {description && <p className="mt-2 text-muted-foreground">{description}</p>}
          <div className="mt-7">{children}</div>
        </div>
      </main>
    </div>
  );
}
