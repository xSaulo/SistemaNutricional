import {
  Activity,
  Building2,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  Library,
  Sun,
  Apple,
  BicepsFlexed,
  BookOpen,
  CalendarDays,
  ChartColumn,
  ClipboardCheck,
  ClipboardList,
  Dumbbell,
  House,
  Inbox,
  LogOut,
  type LucideIcon,
  Menu,
  MessageCircle,
  Search,
  Settings,
  ShieldCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useCan } from '@/features/auth/permissions';
import { cn } from '@/lib/cn';
import { Initials } from '@/components/ui/avatar';
import { useCurrentSession } from '@/features/auth/require-session';
import { useLogout } from '@/features/auth/session';
import { NotificationBell } from '@/features/notifications/bell';
import { OrganizationLogo, useOrganization } from '@/features/organization/organization';
import { useUnreadMessages } from '@/features/messaging/queries';
import { useDataRequestCount } from '@/features/privacy/queries';
import { useNewLeadCount } from '@/features/site/queries';
import { ProfileSwitcher } from './profile-switcher';
import { ShellTitleContext } from './shell-title';

/** Marco del panel del equipo (nutricionistas, entrenadores, asistentes). */
export function AppShell() {
  return <FullShell />;
}

type NavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  show: boolean;
  count?: number;
  countLabel?: string;
};

type NavGroup = { title: string; icon: LucideIcon; tone: string; items: NavItem[] };

/** Menú lateral agrupado (D136): lo de todos los días, la biblioteca y la clínica. Cada grupo tiene su ícono en un círculo pastel (D173). */
function useNavGroups(): NavGroup[] {
  const can = useCan();
  const requests = useDataRequestCount(can('privacy.manage'));
  const unread = useUnreadMessages(false, can('messages.manage'));
  const newLeads = useNewLeadCount(can('leads.manage'));
  const groups: NavGroup[] = [
    {
      title: 'Día a día',
      icon: Sun,
      tone: 'bg-accent-soft text-accent-soft-foreground',
      items: [
        { to: '/app', label: 'Inicio', icon: House, end: true, show: true },
        {
          to: '/app/clientes',
          label: 'Clientes',
          icon: Users,
          show: can('clients.read'),
        },
        {
          to: '/app/entrenamientos',
          label: 'Entrenamientos',
          icon: BicepsFlexed,
          show: can('clients.read') && can('training.routines.write'),
        },
        {
          to: '/app/mensajes',
          label: 'Mensajes',
          icon: MessageCircle,
          show: can('messages.manage'),
          count: unread.data,
          countLabel: 'sin leer',
        },
        {
          to: '/app/agenda',
          label: 'Agenda',
          icon: CalendarDays,
          show: can('appointments.manage'),
        },
        {
          to: '/app/interesados',
          label: 'Interesados',
          icon: Inbox,
          show: can('leads.manage'),
          count: newLeads.data,
          countLabel: 'nuevas',
        },
      ],
    },
    {
      title: 'Biblioteca',
      icon: Library,
      tone: 'bg-peach-soft text-peach-soft-foreground',
      items: [
        {
          to: '/app/plantillas',
          label: 'Plantillas',
          icon: ClipboardList,
          show: can('nutrition.plans.read'),
        },
        {
          to: '/app/alimentos',
          label: 'Alimentos',
          icon: Apple,
          show: can('nutrition.plans.read'),
        },
        {
          to: '/app/rutinas',
          label: 'Rutinas',
          icon: Dumbbell,
          show: can('training.routines.read'),
        },
        {
          to: '/app/ejercicios',
          label: 'Ejercicios',
          icon: Activity,
          show: can('training.routines.read'),
        },
        {
          to: '/app/cuestionarios',
          label: 'Cuestionarios',
          icon: ClipboardCheck,
          show: can('questionnaires.read'),
        },
        { to: '/app/guias', label: 'Guías', icon: BookOpen, show: true },
      ],
    },
    {
      title: 'Clínica',
      icon: Building2,
      tone: 'bg-violet-soft text-violet-soft-foreground',
      items: [
        {
          to: '/app/reportes',
          label: 'Reportes',
          icon: ChartColumn,
          show: can('clients.read') && (can('measurements.read') || can('adherence.read') || can('questionnaires.read')),
        },
        {
          to: '/app/solicitudes',
          label: 'Solicitudes',
          icon: ShieldCheck,
          show: can('privacy.manage'),
          count: requests.data?.open,
          countLabel: 'abiertas',
        },
        {
          to: '/app/equipo',
          label: 'Equipo',
          icon: UserCog,
          show: can('members.read'),
        },
        {
          to: '/app/configuracion',
          label: 'Configuración',
          icon: Settings,
          show: can('organization.manage') || can('roles.manage'),
        },
      ],
    },
  ];
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => i.show) })).filter((g) => g.items.length > 0);
}

const COLLAPSED_KEY = 'sn.menu.colapsado';
const CLOSED_GROUPS_KEY = 'sn.menu.grupos-cerrados';

function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function store(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Sin almacenamiento (modo privado): el menú igual funciona.
  }
}

const normalize = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

function isActivePath(pathname: string, to: string) {
  return to === '/app' ? pathname === '/app' || pathname === '/app/' : pathname === to || pathname.startsWith(`${to}/`);
}

const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function CountPill({ n, label }: { n: number; label?: string }) {
  return (
    <span className="min-w-5 rounded-full bg-attention px-1.5 text-center text-[11px] font-semibold leading-5 text-attention-foreground" aria-label={`${n} ${label ?? ''}`.trim()}>
      {n > 99 ? '99+' : n}
    </span>
  );
}

/**
 * Menú lateral blanco (D141): buscador arriba, grupos plegables con su ícono
 * de color y la persona abajo. En la computadora se puede plegar a solo íconos.
 */
function Sidebar({ collapsed = false, onToggleCollapsed, onNavigate }: { collapsed?: boolean; onToggleCollapsed?: () => void; onNavigate?: () => void }) {
  const session = useCurrentSession();
  const org = useOrganization();
  const groups = useNavGroups();
  const { pathname } = useLocation();
  const [query, setQuery] = useState('');
  const [closed, setClosed] = useState<string[]>(() => readStored(CLOSED_GROUPS_KEY, []));
  const name = `${session.user.firstName} ${session.user.lastName}`.trim();
  const q = normalize(query.trim());
  const shown = useMemo(
    () => (q ? groups.map((g) => ({ ...g, items: g.items.filter((i) => normalize(i.label).includes(q)) })).filter((g) => g.items.length > 0) : groups),
    [groups, q],
  );
  const toggleGroup = (title: string) => {
    const next = closed.includes(title) ? closed.filter((t) => t !== title) : [...closed, title];
    setClosed(next);
    store(CLOSED_GROUPS_KEY, next);
  };

  return (
    <div className="flex h-full flex-col border-r border-border/70 bg-sidebar/90 text-sidebar-foreground backdrop-blur-xl">
      <div className={cn('flex h-16 shrink-0 items-center gap-3', collapsed ? 'justify-center px-2' : 'px-4')}>
        <OrganizationLogo className="size-9 shrink-0 text-sm" />
        {!collapsed && (
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate font-bold tracking-tight">{org.branding.displayName ?? org.name}</p>
            <p className="truncate text-xs text-muted-foreground">Panel del equipo</p>
          </div>
        )}
      </div>

      {!collapsed && (
        <div className="px-3 pb-2 pt-1">
          <label className="relative block">
            <span className="sr-only">Buscar en el menú</span>
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar en el menú…"
              className="h-10 w-full rounded-full border border-transparent bg-muted pl-9 pr-3 text-sm placeholder:text-muted-foreground focus-visible:border-primary focus-visible:bg-card focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15"
            />
          </label>
        </div>
      )}

      <nav aria-label="Secciones" className={cn('flex-1 overflow-y-auto py-3', collapsed ? 'px-2' : 'px-3')}>
        {shown.length === 0 && <p className="px-2 py-4 text-sm text-muted-foreground">Ninguna sección se llama así.</p>}
        <ul className="space-y-1">
          {shown.map((g) => {
            const hasActive = g.items.some((i) => isActivePath(pathname, i.to));
            const open = collapsed || !!q || hasActive || !closed.includes(g.title);
            const groupCount = g.items.reduce((sum, i) => sum + (i.count ?? 0), 0);
            return (
              <li key={g.title} className={cn(collapsed && 'border-b pb-1 last:border-b-0')}>
                {!collapsed && (
                  <button
                    type="button"
                    onClick={() => toggleGroup(g.title)}
                    aria-expanded={open}
                    disabled={hasActive || !!q}
                    className={cn('flex min-h-11 w-full items-center gap-3 rounded-full px-2 text-left text-[15px] font-bold hover:bg-muted disabled:cursor-default disabled:hover:bg-transparent lg:min-h-10', focusRing)}
                  >
                    <span className={cn('grid size-8 shrink-0 place-items-center rounded-full', g.tone)}>
                      <g.icon aria-hidden className="size-[18px]" strokeWidth={2} />
                    </span>
                    <span className="min-w-0 flex-1 truncate">{g.title}</span>
                    {!open && groupCount > 0 && <CountPill n={groupCount} label="pendientes" />}
                    <ChevronDown aria-hidden className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
                  </button>
                )}
                {open && (
                  <ul className={cn('animate-enter space-y-0.5', collapsed ? 'py-1' : 'mb-1 ml-[1.375rem] border-l pl-3')}>
                    {g.items.map((n) => (
                      <li key={n.to}>
                        <NavLink
                          to={n.to}
                          end={n.end}
                          onClick={onNavigate}
                          title={collapsed ? n.label : undefined}
                          aria-label={collapsed ? n.label : undefined}
                          className={({ isActive }) =>
                            cn(
                              'relative flex min-h-11 items-center gap-3 rounded-full text-sm transition-[background-color,color,box-shadow] duration-200 lg:min-h-9',
                              collapsed ? 'justify-center px-0' : 'px-2.5',
                              focusRing,
                              isActive
                                ? 'bg-linear-to-r from-secondary to-info-soft font-semibold text-secondary-foreground shadow-soft'
                                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                            )
                          }
                        >
                          {({ isActive }) => (
                            <>
                              <n.icon aria-hidden className="size-[18px] shrink-0" strokeWidth={isActive ? 2.25 : 1.9} />
                              {!collapsed && <span className="min-w-0 flex-1 truncate">{n.label}</span>}
                              {!!n.count &&
                                (collapsed ? (
                                  <span aria-label={`${n.count} ${n.countLabel ?? ''}`} className="absolute right-1.5 top-1.5 size-2 rounded-full bg-attention ring-2 ring-card" />
                                ) : (
                                  <CountPill n={n.count} label={n.countLabel} />
                                ))}
                            </>
                          )}
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </nav>

      {onToggleCollapsed && (
        <div className="border-t px-3 py-2">
          <button
            type="button"
            onClick={onToggleCollapsed}
            className={cn('flex min-h-9 w-full items-center justify-center gap-2 rounded-lg text-sm text-muted-foreground hover:bg-muted hover:text-foreground', focusRing)}
            aria-label={collapsed ? 'Abrir el menú' : 'Plegar el menú'}
            title={collapsed ? 'Abrir el menú' : 'Plegar el menú'}
          >
            {collapsed ? <ChevronsRight aria-hidden className="size-4" /> : <ChevronsLeft aria-hidden className="size-4" />}
            {!collapsed && 'Plegar'}
          </button>
        </div>
      )}

      <div className={cn('flex items-center gap-1 border-t p-2', collapsed && 'flex-col')}>
        <NavLink
          to="/app/cuenta"
          onClick={onNavigate}
          aria-label={`Mi cuenta: ${name}`}
          title={collapsed ? name : undefined}
          className={({ isActive }) => cn('flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-full p-1.5 hover:bg-muted', focusRing, isActive && 'bg-muted', collapsed && 'flex-none')}
        >
          <Initials name={name} className="size-9 bg-violet-soft text-sm text-violet-soft-foreground" />
          {!collapsed && (
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-sm font-semibold">{name}</span>
              <span className="block truncate text-xs uppercase tracking-wide text-muted-foreground">{session.membership?.roleName ?? 'Mi cuenta'}</span>
            </span>
          )}
        </NavLink>
        <SidebarLogout />
      </div>
    </div>
  );
}

function SidebarLogout() {
  const logout = useLogout();
  const navigate = useNavigate();
  return (
    <button
      type="button"
      disabled={logout.isPending}
      aria-label="Salir"
      title="Salir"
      onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/ingresar', { replace: true }) })}
      className={cn('inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-60', focusRing)}
    >
      <LogOut aria-hidden className="size-[18px]" strokeWidth={1.9} />
    </button>
  );
}

/** En el celular el menú se abre como un panel sobre la pantalla. */
function MobileMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menú">
      <div className="absolute inset-0 bg-foreground/30 backdrop-blur-[2px]" onClick={onClose} aria-hidden />
      <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-xl">
        <Sidebar onNavigate={onClose} />
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Cerrar el menú"
          className={cn('absolute right-2 top-2.5 inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted', focusRing)}
        >
          <X aria-hidden className="size-5" />
        </button>
      </div>
    </div>
  );
}

/** Dónde está la persona: grupo y sección del menú. */
function useCrumb() {
  const { pathname } = useLocation();
  const groups = useNavGroups();
  const extra = [
    { to: '/app/cuenta', label: 'Mi cuenta', group: 'Tu cuenta', icon: UserCog },
    { to: '/app/avisos', label: 'Avisos', group: 'Tu cuenta', icon: UserCog },
  ];
  const all = [...groups.flatMap((g) => g.items.map((i) => ({ to: i.to, label: i.label, group: g.title, icon: g.icon }))), ...extra];
  return all.filter((i) => isActivePath(pathname, i.to)).sort((a, b) => b.to.length - a.to.length)[0];
}

const clockFmt = new Intl.DateTimeFormat('es-CR', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/** Fecha y hora de la computadora, como en el encabezado de la propuesta. */
function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <time dateTime={now.toISOString()} className="hidden whitespace-nowrap text-sm tabular-nums text-muted-foreground xl:block">
      {clockFmt.format(now).replace(/\.$/, '.')}
    </time>
  );
}

function UserChip() {
  const session = useCurrentSession();
  const name = `${session.user.firstName} ${session.user.lastName}`.trim();
  return (
    <NavLink
      to="/app/cuenta"
      aria-label={`Mi cuenta: ${name}`}
      className={({ isActive }) => cn('flex min-h-11 items-center gap-2.5 rounded-full px-1.5 pr-3 hover:bg-muted', focusRing, isActive && 'bg-muted')}
    >
      <Initials name={name} className="size-9 bg-violet-soft text-sm text-violet-soft-foreground" />
      <span className="hidden min-w-0 max-w-44 leading-tight md:block">
        <span className="block truncate text-sm font-semibold">{name}</span>
        <span className="block truncate text-[11px] uppercase tracking-wide text-muted-foreground">{session.membership?.roleName ?? 'Mi cuenta'}</span>
      </span>
      <ChevronDown aria-hidden className="hidden size-4 text-muted-foreground md:block" />
    </NavLink>
  );
}

function FullShell() {
  const org = useOrganization();
  const crumb = useCrumb();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => readStored(COLLAPSED_KEY, false));
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const toggleCollapsed = useCallback(() => {
    setCollapsed((c) => {
      store(COLLAPSED_KEY, !c);
      return !c;
    });
  }, []);
  const orgName = org.branding.displayName ?? org.name;

  return (
    <ShellTitleContext.Provider value={crumb?.label ?? null}>
      <div className={cn('min-h-dvh transition-[padding] lg:pl-64', collapsed && 'lg:pl-[4.75rem]')}>
        <aside className={cn('fixed inset-y-0 left-0 z-30 hidden w-64 lg:block', collapsed && 'w-[4.75rem]')}>
          <Sidebar collapsed={collapsed} onToggleCollapsed={toggleCollapsed} />
        </aside>
        <MobileMenu open={menuOpen} onClose={closeMenu} />
        <header className="sticky top-0 z-20 border-b border-border/60 bg-card/70 backdrop-blur-xl">
          <div className="flex h-16 items-center gap-3 px-4 lg:px-6">
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Abrir el menú"
              aria-expanded={menuOpen}
              className={cn('-ml-1 inline-flex size-11 items-center justify-center rounded-lg hover:bg-muted lg:hidden', focusRing)}
            >
              <Menu aria-hidden className="size-6" />
            </button>
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={collapsed ? 'Abrir el menú' : 'Plegar el menú'}
              className={cn('-ml-2 hidden size-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground lg:inline-flex', focusRing)}
            >
              <Menu aria-hidden className="size-5" />
            </button>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                <span className="truncate">{orgName}</span>
                {crumb && (
                  <>
                    <span aria-hidden>›</span>
                    <span className="truncate">{crumb.label}</span>
                  </>
                )}
              </p>
              {crumb ? (
                <p className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-base font-bold">{crumb.label}</span>
                  <span className="hidden shrink-0 items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground sm:inline-flex">
                    <crumb.icon aria-hidden className="size-3" />
                    {crumb.group}
                  </span>
                </p>
              ) : (
                <p className="truncate text-base font-bold">{orgName}</p>
              )}
            </div>
            <Clock />
            <ProfileSwitcher />
            <NotificationBell to="/app/avisos" />
            <UserChip />
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 lg:px-8">
          {/* Cada pantalla entra suave (D143). */}
          <div key={location.pathname} className="animate-enter">
            <Outlet />
          </div>
        </main>
      </div>
    </ShellTitleContext.Provider>
  );
}
