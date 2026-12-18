import { Navigate, NavLink, Outlet } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { useCan } from '@/features/auth/permissions';
import { SECTION_TABS_CLASS, sectionTabClass } from '@/components/section-tabs';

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
      <nav className={SECTION_TABS_CLASS} aria-label="Secciones de configuración">
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            className={({ isActive }) => sectionTabClass(isActive)}
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
