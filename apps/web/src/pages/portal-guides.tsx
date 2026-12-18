import { LEARNING_CATEGORIES, LEARNING_CATEGORY_LABELS } from '@sn/shared';
import { Link, useParams } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Card, CardContent } from '@/components/ui/card';
import { GuideBody } from '@/features/learning/guide-body';
import { usePortalGuide, usePortalGuides } from '@/features/learning/queries';

/** Guías en el portal: cómo pesar alimentos, medir porciones y el agua del día. */
export function PortalGuidesPage() {
  const list = usePortalGuides();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight">Guías</h1>
        <p className="text-sm text-muted-foreground">Cómo pesar tus alimentos y medir las porciones de tu plan.</p>
      </div>
      {list.isPending ? (
        <p className="text-muted-foreground">Cargando…</p>
      ) : list.error ? (
        <Alert>{list.error.message}</Alert>
      ) : list.data.length === 0 ? (
        <p className="text-muted-foreground">Todavía no hay guías.</p>
      ) : (
        LEARNING_CATEGORIES.map((cat) => {
          const items = list.data.filter((g) => g.category === cat);
          if (!items.length) return null;
          return (
            <section key={cat} className="space-y-2">
              <h2 className="text-sm font-medium text-muted-foreground">{LEARNING_CATEGORY_LABELS[cat]}</h2>
              <ul className="space-y-2">
                {items.map((g) => (
                  <li key={g.id}>
                    <Link to={`/portal/guias/${g.id}`} className="block rounded-lg border bg-card p-4 hover:border-primary">
                      <p className="font-medium">{g.title}</p>
                      {g.summary && <p className="text-sm text-muted-foreground">{g.summary}</p>}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}

export function PortalGuidePage() {
  const { id = '' } = useParams();
  const guide = usePortalGuide(id);
  return (
    <div className="space-y-4">
      <Link to="/portal/guias" className="text-sm text-primary hover:underline">
        ← Guías
      </Link>
      {guide.isPending ? (
        <p className="text-muted-foreground">Cargando…</p>
      ) : guide.error ? (
        <Alert>{guide.error.message}</Alert>
      ) : (
        <>
          <h1 className="text-3xl font-extrabold tracking-tight">{guide.data.title}</h1>
          <Card>
            <CardContent className="pt-6">
              <GuideBody source={guide.data.bodyMd} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
