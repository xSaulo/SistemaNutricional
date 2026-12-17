import type { OrganizationSecurity, OrganizationSecurityInfo } from '@sn/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';

const KEY = ['organization-security'] as const;

/** Configuración → Seguridad: exigir el segundo factor al equipo. */
export function SecuritySettingsPage() {
  const qc = useQueryClient();
  const info = useQuery({ queryKey: KEY, queryFn: () => api<OrganizationSecurityInfo>('/organization/security') });
  const save = useMutation({
    mutationFn: (input: OrganizationSecurity) => api<OrganizationSecurityInfo>('/organization/security', { method: 'PUT', body: input }),
    onSuccess: (r) => qc.setQueryData(KEY, r),
  });
  const d = info.data;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Segundo factor para el equipo</CardTitle>
        <CardDescription>
          Con esta opción, todas las personas del equipo deben usar un código de una app autenticadora además de la contraseña. Los clientes del
          portal pueden activarlo por su cuenta, pero no se les exige.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {info.error && <Alert>{info.error.message}</Alert>}
        {save.error && <Alert>{save.error.message}</Alert>}
        {d && (
          <>
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-primary"
                checked={d.requireMemberMfa}
                disabled={save.isPending}
                onChange={(e) => save.mutate({ requireMemberMfa: e.target.checked })}
              />
              <span className="text-sm">
                <span className="font-medium">Exigir el segundo factor a todo el equipo</span>
                <span className="block text-muted-foreground">
                  Quien no lo tenga lo configura la próxima vez que ingrese; las sesiones abiertas sin él se cierran al renovarse.
                </span>
              </span>
            </label>
            <p className="text-sm">
              {d.membersWithoutMfa === 0
                ? 'Todo el equipo activo ya lo tiene.'
                : d.membersWithoutMfa === 1
                  ? '1 persona del equipo todavía no lo tiene.'
                  : `${d.membersWithoutMfa} personas del equipo todavía no lo tienen.`}
            </p>
            <p className="text-sm text-muted-foreground">
              Cada persona lo activa en{' '}
              <Link to="/app/cuenta" className="text-primary hover:underline">
                Mi cuenta
              </Link>
              .
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
