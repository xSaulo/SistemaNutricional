import type { LucideIcon } from 'lucide-react';
import { CalendarClock, FileSignature, Globe, ListPlus, ShieldCheck, Store, UserCog } from 'lucide-react';
import { Navigate, NavLink, Outlet } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { useCan } from '@/features/auth/permissions';
import { cn } from '@/lib/cn';

type SettingsTab = { to: string; label: string; hint: string; icon: LucideIcon };

/** Configuración de la organización, con una sección por tema. */
function useSettingsTabs() {
  const can = useCan();
  return [
    can('organization.manage') && { to: 'marca', label: 'Marca', hint: 'Nombre y logo', icon: Store },
    can('roles.manage') && { to: 'roles', label: 'Roles', hint: 'Qué puede hacer cada uno', icon: UserCog },
    can('organization.manage') && { to: 'campos', label: 'Campos del expediente', hint: 'Datos propios de tu equipo', icon: ListPlus },
    can('organization.manage') &&
      can('consents.manage') && { to: 'consentimientos', label: 'Consentimientos', hint: 'Textos que firma el cliente', icon: FileSignature },
    can('organization.manage') && can('appointments.manage') && { to: 'servicios', label: 'Servicios', hint: 'Lo que se agenda', icon: CalendarClock },
    can('organization.manage') && { to: 'sitio', label: 'Sitio público', hint: 'Tu página y el contacto', icon: Globe },
    can('organization.manage') && { to: 'seguridad', label: 'Seguridad', hint: 'Segundo factor del equipo', icon: ShieldCheck },
  ].filter(Boolean) as SettingsTab[];
}

/** Abre la primera sección a la que el rol tiene acceso. */
export function SettingsIndex() {
  const first = useSettingsTabs()[0];
  if (!first) return <p className="text-muted-foreground">Tu rol no tiene acceso a la configuración.</p>;
  return <Navigate to={first.to} replace />;
}

export function SettingsLayout() {
  const tabs = useSettingsTabs();
  return (
    <div className="space-y-6">
      <PageHeader title="Configuración" description="Lo que comparte todo tu equipo: la marca, los roles, el expediente, la agenda y el sitio." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <nav aria-label="Secciones de configuración" className="min-w-0 lg:self-start">
          <ul className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:rounded-xl lg:border lg:bg-card lg:p-2 lg:shadow-sm">
            {tabs.map((t) => (
              <li key={t.to} className="shrink-0">
                <NavLink
                  to={t.to}
                  className={({ isActive }) =>
                    cn(
                      'flex min-h-10 items-center gap-3 whitespace-nowrap rounded-full px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:rounded-lg lg:px-3 lg:py-2',
                      isActive
                        ? 'bg-secondary text-secondary-foreground ring-1 ring-primary/30 lg:ring-0'
                        : 'bg-card text-muted-foreground ring-1 ring-border hover:text-foreground lg:bg-transparent lg:ring-0 lg:hover:bg-muted/60',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <t.icon className={cn('hidden size-4 shrink-0 lg:block', isActive ? 'text-primary' : 'text-muted-foreground')} aria-hidden />
                      <span className="lg:min-w-0">
                        <span className="block">{t.label}</span>
                        <span className="hidden text-xs font-normal text-muted-foreground lg:block">{t.hint}</span>
                      </span>
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
