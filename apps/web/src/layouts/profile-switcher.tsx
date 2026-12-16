import type { SessionKind } from '@sn/shared';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { useCurrentSession } from '@/features/auth/require-session';
import { homeFor, useSwitchProfile } from '@/features/auth/session';

const LABELS: Record<SessionKind, string> = { member: 'Ir al panel del equipo', client: 'Ir a mi portal' };

/** Para quien es parte del equipo y además cliente de la organización. */
export function ProfileSwitcher() {
  const session = useCurrentSession();
  const navigate = useNavigate();
  const switchProfile = useSwitchProfile();
  const other = session.availableKinds.find((k) => k !== session.kind);
  if (!other) return null;
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={switchProfile.isPending}
      onClick={() => switchProfile.mutate(other, { onSuccess: (info) => navigate(homeFor(info.kind), { replace: true }) })}
    >
      {LABELS[other]}
    </Button>
  );
}
