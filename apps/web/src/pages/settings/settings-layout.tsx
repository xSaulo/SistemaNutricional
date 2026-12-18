import { Navigate, NavLink, Outlet } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { useCan } from '@/features/auth/permissions';
import { cn } from '@/lib/cn';

/** Configuración de la organización, con una pestaña por tema. */
function useSettingsTabs() {
  const can = useCan();
  return [
    can('organization.manage') && { to: 'marca', label: 'Marca' },
    can('roles.manage') && { to: 'roles', label: 'Roles' },
    can('organization.manage') && { to: 'campos', label: 'Campos del expediente' },
    can('organization.manage') && can('consents.manage') && { to: 'consentimientos', label: 'Consentimientos' },
    can('organization.manage') && can('appointments.manage') && { to: 'servicios', label: 'Servicios' },
    can('organization.manage') && { to: 'sitio', label: 'Sitio público' },
    can('organization.manage') && { to: 'seguridad', label: 'Seguridad' },
    can('billing.manage') && { to: 'plan', label: 'Plan y pagos' },
  ].filter(Boolean) as Array<{ to: string; label: string }>;
}

/** Abre la primera pestaña a la que el rol tiene acceso. */
export function SettingsIndex() {
  const first = useSettingsTabs()[0];
  if (!first) return <p className="text-muted-foreground">Tu rol no tiene acceso a la configuración.</p>;
  return <Navigate to={first.to} replace />;
}

export function SettingsLayout() {
  const tabs = useSettingsTabs();
  return (
    <div className="space-y-6">
      <PageHeader title="Configuración" />
      <nav className="flex gap-1 overflow-x-auto border-b sm:flex-wrap sm:overflow-visible" aria-label="Secciones de configuración">
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            className={({ isActive }) =>
              cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm', isActive ? 'border-primary font-medium' : 'border-transparent text-muted-foreground hover:text-foreground')
            }
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
