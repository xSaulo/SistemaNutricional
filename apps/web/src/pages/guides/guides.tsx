import {
  GUIDE_ILLUSTRATIONS,
  type GuideIllustration,
  LEARNING_CATEGORIES,
  LEARNING_CATEGORY_LABELS,
  type LearningCategory,
  type LearningResource,
  learningResourceInputSchema,
  type LearningResourceSummary,
} from '@sn/shared';
import { type FormEvent, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { celebrate } from '@/components/form/celebrate';
import { FormField } from '@/components/form-field';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useCan } from '@/features/auth/permissions';
import { GUIDE_CATEGORY_ICON } from '@/features/learning/category-icon';
import { GuideBody } from '@/features/learning/guide-body';
import { useCopyGuide, useDeleteGuide, useGuide, useGuides, useSaveGuide } from '@/features/learning/queries';
import { fieldErrorsOf } from '@/lib/api';
import { zodFieldErrors } from '@/lib/zod-errors';
import { Loading } from '@/components/loading';
import { BackButton } from '@/components/back-button';
import { confirmDialog } from '@/components/confirm-dialog';

function GuideBadges({ g, all }: { g: LearningResourceSummary; all: LearningResourceSummary[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {g.isPlatform ? <Badge>De la plataforma</Badge> : g.basedOnId ? <Badge tone="primary">Copia ajustada</Badge> : <Badge tone="primary">Propia</Badge>}
      {!g.isPlatform && !g.isPublished && <Badge tone="accent">Sin publicar</Badge>}
      {g.replacedById && (
        <Badge tone="accent">{all.find((x) => x.id === g.replacedById)?.isPublished ? 'Reemplazada por su copia' : 'Oculta (copia sin publicar)'}</Badge>
      )}
    </div>
  );
}

/** Guías para los clientes: las de la plataforma y las propias. */
export function GuidesPage() {
  const can = useCan();
  const list = useGuides();
  const copy = useCopyGuide();
  const navigate = useNavigate();
  const manage = can('learning.manage');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Guías"
        description="Lo que ven tus clientes en el portal sobre cómo pesar alimentos y medir porciones."
        actions={
          manage && (
            <Link to="/app/guias/nueva" className={buttonVariants()}>
              Nueva guía
            </Link>
          )
        }
      />
      {copy.error && <Alert>{copy.error.message}</Alert>}
      {list.isPending ? (
        <Loading />
      ) : list.error ? (
        <Alert>{list.error.message}</Alert>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.data.map((g) => {
            const Icon = GUIDE_CATEGORY_ICON[g.category];
            return (
              <li key={g.id} className="flex flex-col gap-3 rounded-xl border bg-card p-5 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <span className="grid size-12 place-items-center rounded-2xl bg-secondary text-primary">
                    <Icon className="size-6" aria-hidden />
                  </span>
                  <GuideBadges g={g} all={list.data} />
                </div>
                <div className="flex-1 space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{LEARNING_CATEGORY_LABELS[g.category]}</p>
                  <Link to={`/app/guias/${g.id}`} className="block font-display text-lg font-bold leading-snug hover:text-primary">
                    {g.title}
                  </Link>
                  {g.summary && <p className="text-sm text-muted-foreground">{g.summary}</p>}
                </div>
                {manage && (
                  <div>
                    {g.isPlatform ? (
                      g.replacedById ? (
                        <Link to={`/app/guias/${g.replacedById}/editar`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                          Editar su copia
                        </Link>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={copy.isPending}
                          onClick={() => copy.mutate(g.id, { onSuccess: (c) => navigate(`/app/guias/${c.id}/editar`) })}
                        >
                          Copiar para ajustar
                        </Button>
                      )
                    ) : (
                      <Link to={`/app/guias/${g.id}/editar`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                        Editar
                      </Link>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Ver una guía como la ve el cliente. */
export function GuideViewPage() {
  const { id = '' } = useParams();
  const can = useCan();
  const guide = useGuide(id);
  const g = guide.data;
  return (
    <div className="space-y-6">
      <BackButton to="/app/guias" where="a Guías" />
      {guide.isPending ? (
        <Loading />
      ) : guide.error || !g ? (
        <Alert>{guide.error?.message ?? 'No encontramos esa guía.'}</Alert>
      ) : (
        <>
          <PageHeader
            title={g.title}
            description={LEARNING_CATEGORY_LABELS[g.category]}
            actions={
              can('learning.manage') &&
              !g.isPlatform && (
                <Link to={`/app/guias/${g.id}/editar`} className={buttonVariants({ variant: 'outline' })}>
                  Editar
                </Link>
              )
            }
          />
          {g.isPlatform && (
            <p className="text-sm text-muted-foreground">
              Esta guía es de la plataforma. Para cambiarla, copiala desde la lista: la copia la reemplaza en el portal.
            </p>
          )}
          <Card className="max-w-2xl">
            <CardContent className="pt-6">
              <GuideBody source={g.bodyMd} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

const HELP = [
  ['## Título', 'un título; ### para uno más pequeño'],
  ['- algo', 'una lista; 1. para numerarla'],
  ['**texto**', 'en negrita'],
  ['> consejo', 'un recuadro de consejo'],
  ['| a | b |', 'una tabla; la primera fila es el encabezado'],
] as const;

function GuideEditor({ guide }: { guide: LearningResource | null }) {
  const navigate = useNavigate();
  const save = useSaveGuide();
  const remove = useDeleteGuide();
  const [category, setCategory] = useState<LearningCategory>(guide?.category ?? 'portion_guide');
  const [title, setTitle] = useState(guide?.title ?? '');
  const [summary, setSummary] = useState(guide?.summary ?? '');
  const [body, setBody] = useState(guide?.bodyMd ?? '');
  const [published, setPublished] = useState(guide?.isPublished ?? false);
  const [order, setOrder] = useState(String(guide?.sortOrder ?? 0));
  const [local, setLocal] = useState<Record<string, string>>({});
  const textarea = useRef<HTMLTextAreaElement>(null);
  const fields = { ...fieldErrorsOf(save.error), ...local };

  const insert = (key: GuideIllustration) => {
    const el = textarea.current;
    const snippet = `\n![${GUIDE_ILLUSTRATIONS[key]}](ilustracion:${key})\n`;
    const at = el?.selectionStart ?? body.length;
    setBody(body.slice(0, at) + snippet + body.slice(at));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = learningResourceInputSchema.safeParse({ category, title, summary, bodyMd: body, isPublished: published, sortOrder: order });
    if (!parsed.success) {
      setLocal(zodFieldErrors(parsed.error));
      return;
    }
    setLocal({});
    save.mutate(
      { id: guide?.id ?? null, body: parsed.data },
      {
        onSuccess: (g) => {
          celebrate({ title: 'Guía guardada', description: g.title });
          navigate(`/app/guias/${g.id}`);
        },
      },
    );
  };

  return (
    <form onSubmit={submit} className="grid gap-6 lg:grid-cols-2" noValidate>
      <div className="space-y-3">
        <FormField id="guide-title" label="Título" error={fields.title}>
          <Input id="guide-title" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} aria-invalid={!!fields.title} />
        </FormField>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <FormField id="guide-category" label="Tema" error={fields.category}>
            <Select id="guide-category" value={category} onChange={(e) => setCategory(e.target.value as LearningCategory)}>
              {LEARNING_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {LEARNING_CATEGORY_LABELS[c]}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField id="guide-order" label="Orden" error={fields.sortOrder}>
            <Input id="guide-order" type="number" className="w-24" min={0} max={999} value={order} onChange={(e) => setOrder(e.target.value)} />
          </FormField>
        </div>
        <FormField id="guide-summary" label="Resumen (opcional)" error={fields.summary}>
          <Input id="guide-summary" maxLength={300} value={summary} onChange={(e) => setSummary(e.target.value)} />
        </FormField>
        <FormField id="guide-body" label="Contenido" error={fields.bodyMd}>
          <Textarea id="guide-body" ref={textarea} rows={18} className="font-mono text-sm" value={body} onChange={(e) => setBody(e.target.value)} aria-invalid={!!fields.bodyMd} />
        </FormField>
        <div className="space-y-1">
          <p className="text-sm font-medium">Agregar una ilustración</p>
          <div className="flex flex-wrap gap-1">
            {(Object.keys(GUIDE_ILLUSTRATIONS) as GuideIllustration[]).map((k) => (
              <Button key={k} type="button" size="sm" variant="outline" onClick={() => insert(k)}>
                {GUIDE_ILLUSTRATIONS[k]}
              </Button>
            ))}
          </div>
        </div>
        <details className="text-sm text-muted-foreground">
          <summary className="cursor-pointer">Cómo dar formato</summary>
          <ul className="mt-2 space-y-1">
            {HELP.map(([code, text]) => (
              <li key={code}>
                <code className="rounded bg-muted px-1">{code}</code> {text}
              </li>
            ))}
            <li>Dejá un renglón vacío entre párrafos.</li>
          </ul>
        </details>
        <div className="flex items-center gap-2">
          <input id="guide-published" type="checkbox" className="size-4" checked={published} onChange={(e) => setPublished(e.target.checked)} />
          <Label htmlFor="guide-published">Publicada: los clientes la ven en el portal</Label>
        </div>
        {guide?.basedOnId && (
          <p className="text-sm text-muted-foreground">
            Esta copia reemplaza a la guía de la plataforma en el portal. Sin publicar, ninguna de las dos se ve.
          </p>
        )}
        {(save.error ?? remove.error) && !Object.keys(fieldErrorsOf(save.error)).length && <Alert>{(save.error ?? remove.error)?.message}</Alert>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={save.isPending}>
            Guardar
          </Button>
          <Link to={guide ? `/app/guias/${guide.id}` : '/app/guias'} className={buttonVariants({ variant: 'ghost' })}>
            Cancelar
          </Link>
          {guide && (
            <Button
              type="button"
              variant="ghost"
              className="ml-auto text-destructive"
              disabled={remove.isPending}
              onClick={async () => {
                const ok = await confirmDialog(
                  guide.basedOnId
                    ? { title: '¿Borrar esta copia?', description: 'Vuelve a verse la guía de la plataforma.', confirmLabel: 'Borrar', tone: 'danger' }
                    : { title: '¿Borrar esta guía?', confirmLabel: 'Borrar', tone: 'danger' },
                );
                if (ok) remove.mutate(guide.id, { onSuccess: () => navigate('/app/guias') });
              }}
            >
              Borrar
            </Button>
          )}
        </div>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{title || 'Vista previa'}</CardTitle>
          <CardDescription>Así la ve el cliente.</CardDescription>
        </CardHeader>
        <CardContent>{body.trim() ? <GuideBody source={body} /> : <p className="text-sm text-muted-foreground">Escribí el contenido para verlo aquí.</p>}</CardContent>
      </Card>
    </form>
  );
}

/** Crear o editar una guía propia. */
export function GuideEditPage() {
  const { id } = useParams();
  const guide = useGuide(id ?? null);
  return (
    <div className="space-y-6">
      <BackButton to="/app/guias" where="a Guías" />
      <PageHeader title={id ? 'Editar guía' : 'Nueva guía'} />
      {!id ? (
        <GuideEditor guide={null} />
      ) : guide.isPending ? (
        <Loading />
      ) : guide.error || !guide.data ? (
        <Alert>{guide.error?.message ?? 'No encontramos esa guía.'}</Alert>
      ) : guide.data.isPlatform ? (
        <Alert>Las guías de la plataforma no se editan. Copiala desde la lista para ajustarla.</Alert>
      ) : (
        <GuideEditor key={guide.data.id} guide={guide.data} />
      )}
    </div>
  );
}
