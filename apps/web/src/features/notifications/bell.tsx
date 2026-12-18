import { NavLink } from 'react-router';
import { cn } from '@/lib/cn';
import { useUnreadCount } from './queries';

/** Campana con el número de avisos sin leer. */
export function NotificationBell({ to }: { to: string }) {
  const unread = useUnreadCount();
  const n = unread.data ?? 0;
  const label = n === 0 ? 'Avisos' : n === 1 ? 'Avisos: 1 sin leer' : `Avisos: ${n > 99 ? 'más de 99' : n} sin leer`;
  return (
    <NavLink
      to={to}
      aria-label={label}
      title={label}
      className={({ isActive }) => cn('relative inline-flex size-10 items-center justify-center rounded-md hover:bg-muted', isActive && 'bg-muted')}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
      {n > 0 && (
        <span className="absolute right-0.5 top-0.5 min-w-5 rounded-full bg-attention px-1 text-center text-[11px] font-semibold leading-5 text-attention-foreground ring-2 ring-card">
          {n > 99 ? '99+' : n}
        </span>
      )}
    </NavLink>
  );
}
