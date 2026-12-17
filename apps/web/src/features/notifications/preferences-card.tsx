import { NOTIFICATION_CATEGORY_HINTS, NOTIFICATION_CATEGORY_LABELS, type NotificationCategory, type NotificationPreference } from '@sn/shared';
import { Alert } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useNotificationPreferences, useSavePreferences } from './queries';

/** Qué avisos recibe por push y cuáles también por correo. `categories` limita las que se muestran. */
export function PreferencesCard({ categories }: { categories: readonly NotificationCategory[] }) {
  const prefs = useNotificationPreferences();
  const save = useSavePreferences();
  const rows = (prefs.data ?? []).filter((p) => categories.includes(p.category));

  const change = (p: NotificationPreference, field: 'push' | 'email', value: boolean) =>
    save.mutate({ preferences: [{ category: p.category, push: field === 'push' ? value : p.push, email: field === 'email' ? value : p.email }] });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Qué te avisamos</CardTitle>
        <CardDescription>El correo se usa solo si el aviso no llegó al teléfono. Todo queda siempre en esta bandeja.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-1">
        {save.error && <Alert>{save.error.message}</Alert>}
        <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 gap-y-3 text-sm">
          <span />
          <span className="text-xs text-muted-foreground">Teléfono</span>
          <span className="text-xs text-muted-foreground">Correo</span>
          {rows.map((p) => (
            <div key={p.category} className="contents">
              <div>
                <p className="font-medium">{NOTIFICATION_CATEGORY_LABELS[p.category]}</p>
                <p className="text-xs text-muted-foreground">{NOTIFICATION_CATEGORY_HINTS[p.category]}</p>
              </div>
              <input
                type="checkbox"
                className="size-5 justify-self-center accent-primary"
                aria-label={`${NOTIFICATION_CATEGORY_LABELS[p.category]} en el teléfono`}
                checked={p.push}
                disabled={save.isPending}
                onChange={(e) => change(p, 'push', e.target.checked)}
              />
              <input
                type="checkbox"
                className="size-5 justify-self-center accent-primary"
                aria-label={`${NOTIFICATION_CATEGORY_LABELS[p.category]} por correo`}
                checked={p.email}
                disabled={save.isPending}
                onChange={(e) => change(p, 'email', e.target.checked)}
              />
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
