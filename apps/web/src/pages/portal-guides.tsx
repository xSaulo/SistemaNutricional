import { LEARNING_CATEGORIES, LEARNING_CATEGORY_LABELS } from '@sn/shared';
import { Link, useParams } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Card, CardContent } from '@/components/ui/card';
import { GuideBody } from '@/features/learning/guide-body';
import { usePortalGuide, usePortalGuides } from '@/features/learning/queries';
import { Loading } from '@/components/loading';
import { BackButton } from '@/components/back-button';
import { PortalHeader } from '@/components/portal-header';
import { BookOpen } from 'lucide-react';
import { GUIDE_CATEGORY_ICON } from '@/features/learning/category-icon';
import { EmptyState } from '@/components/empty-state';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/cn';

/** Guías en el portal: cómo pesar alimentos, medir porciones y el agua del día. */
/** Color de cada grupo de guías, como en los accesos del Inicio. */
const GUIDE_TONE: Record<string, string> = {
  food_weighing: 'bg-info-soft text-info-soft-foreground',
  portion_guide: 'bg-accent-soft text-accent-soft-foreground',
  hydration: 'bg-info-soft text-info-soft-foreground',
  training: 'bg-violet-soft text-violet-soft-foreground',
  general: 'bg-warning-soft text-warning-soft-foreground',
};

export function PortalGuidesPage() {
  const list = usePortalGuides();
  return (
    <div className="space-y-4">
      <PortalHeader icon={BookOpen} tone="bg-accent-soft text-accent-soft-foreground" title="Guías" description="Cómo pesar tus alimentos y medir las porciones de tu plan." />
      {list.isPending ? (
        <Loading />
      ) : list.error ? (
        <Alert>{list.error.message}</Alert>
      ) : list.data.length === 0 ? (
        <EmptyState icon={BookOpen} title="Todavía no hay guías" description="Tu equipo te las comparte aquí cuando estén listas." />
      ) : (
        LEARNING_CATEGORIES.map((cat) => {
          const items = list.data.filter((g) => g.category === cat);
          if (!items.length) return null;
          const CategoryIcon = GUIDE_CATEGORY_ICON[cat];
          return (
            <section key={cat} className="space-y-2">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{LEARNING_CATEGORY_LABELS[cat]}</h2>
              <ul className="space-y-2">
                {items.map((g) => (
                  <li key={g.id}>
                    <Link
                      to={`/portal/guias/${g.id}`}
                      className="lift-hover group flex items-center gap-3 rounded-2xl border bg-card p-4 shadow-[0_1px_3px_rgb(47_58_74/0.06)] hover:border-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span aria-hidden className={cn('grid size-11 shrink-0 place-items-center rounded-2xl', GUIDE_TONE[cat] ?? 'bg-secondary text-secondary-foreground')}>
                        <CategoryIcon className="size-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold leading-snug">{g.title}</span>
                        {g.summary && <span className="block text-sm text-muted-foreground">{g.summary}</span>}
                      </span>
                      <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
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
      <BackButton to="/portal/guias" where="a Guías" />
      {guide.isPending ? (
        <Loading />
      ) : guide.error ? (
        <Alert>{guide.error.message}</Alert>
      ) : (
        <>
          <h1 className="text-2xl font-bold tracking-tight">{guide.data.title}</h1>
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
