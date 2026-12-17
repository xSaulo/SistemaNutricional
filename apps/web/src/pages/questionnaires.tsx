import { QUESTION_TYPE_LABELS, QUESTIONNAIRE_STATUS_LABELS, type QuestionnaireTemplate } from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useCan } from '@/features/auth/permissions';
import { weekLabel } from '@/features/questionnaires/answers';
import { questionnaireKeys, useQuestionnaireReviews, useQuestionnaireTemplate, useQuestionnaireTemplates } from '@/features/questionnaires/queries';
import { QuestionnaireEditor } from '@/features/questionnaires/template-editor';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDate, formatDateTime } from '@/lib/format';

/** Cuestionario semanal: lo que hay por revisar y las plantillas. */
export function QuestionnairesPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('ver') === 'plantillas' ? 'plantillas' : 'revisar';
  return (
    <div className="space-y-6">
      <PageHeader title="Cuestionarios" description="Las respuestas semanales de tus clientes y los cuestionarios que les mandás." />
      <nav className="flex gap-1 border-b" aria-label="Secciones">
        {[
          { key: 'revisar', label: 'Por revisar' },
          { key: 'plantillas', label: 'Cuestionarios' },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            aria-current={tab === t.key ? 'page' : undefined}
            onClick={() => setParams(t.key === 'revisar' ? {} : { ver: t.key }, { replace: true })}
            className={cn(
              '-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm',
              tab === t.key ? 'border-primary font-medium' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {tab === 'revisar' ? <ReviewInbox /> : <TemplatesManager />}
    </div>
  );
}

function ReviewInbox() {
  const list = useQuestionnaireReviews();
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div className="space-y-3">
      {list.error && <Alert>{list.error.message}</Alert>}
      {list.isPending && <p className="text-muted-foreground">Cargando…</p>}
      {list.data && items.length === 0 && <p className="text-muted-foreground">No hay cuestionarios por revisar. Los que contesten tus clientes van a aparecer aquí.</p>}
      {items.length > 0 && (
        <ul className="divide-y rounded-md border bg-card">
          {items.map((r) => (
            <li key={r.id}>
              <Link
                to={`/app/clientes/${r.clientId}?seccion=cuestionario&respuesta=${r.id}`}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 hover:bg-muted/60"
              >
                <div className="min-w-0">
                  <p className="font-medium">{r.clientName}</p>
                  <p className="text-sm text-muted-foreground">
                    {weekLabel(r.periodStart)} · {r.templateName}
                  </p>
                </div>
                <span className="text-sm text-muted-foreground">Contestado el {formatDateTime(r.submittedAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {list.hasNextPage && (
        <Button variant="outline" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
          {list.isFetchingNextPage ? 'Cargando…' : 'Ver más'}
        </Button>
      )}
    </div>
  );
}

function TemplatesManager() {
  const can = useCan();
  const manage = can('questionnaires.manage');
  const qc = useQueryClient();
  const [archived, setArchived] = useState(false);
  const list = useQuestionnaireTemplates(archived);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const shown = useQuestionnaireTemplate(selected);

  const refresh = async (t: QuestionnaireTemplate | null) => {
    if (t) qc.setQueryData(questionnaireKeys.template(t.id), t);
    await qc.invalidateQueries({ queryKey: ['questionnaire-templates'] });
  };
  const act = useMutation({
    mutationFn: async ({ action, id }: { action: 'copy' | 'new-version' | 'publish' | 'retire' | 'restore'; id: string }) => {
      if (action === 'copy') return { template: await api<QuestionnaireTemplate>('/questionnaire-templates', { method: 'POST', body: { fromId: id } }), deleted: false };
      if (action === 'retire') return api<{ deleted: boolean; template: QuestionnaireTemplate | null }>(`/questionnaire-templates/${id}/retire`, { method: 'POST' });
      return { template: await api<QuestionnaireTemplate>(`/questionnaire-templates/${id}/${action}`, { method: 'POST' }), deleted: false };
    },
    onSuccess: async (res, { action }) => {
      await refresh(res.template);
      setNotice(null);
      if (action === 'copy' || action === 'new-version') {
        setArchived(false);
        setSelected(res.template?.id ?? null);
        setEditing(true);
      } else if (action === 'publish') {
        setSelected(res.template?.id ?? null);
        setNotice('Publicado. Los clientes que usan este cuestionario reciben esta versión desde su próximo envío.');
      } else if (action === 'retire') {
        setSelected(null);
        setNotice(res.deleted ? 'Borrador descartado.' : 'Cuestionario archivado.');
      } else {
        setArchived(false);
        setSelected(res.template?.id ?? null);
      }
    },
  });

  if (editing && shown.data) {
    return (
      <QuestionnaireEditor
        key={shown.data.id}
        template={shown.data}
        onSave={async (content) => {
          const t = await api<QuestionnaireTemplate>(`/questionnaire-templates/${shown.data!.id}`, { method: 'PUT', body: content });
          await refresh(t);
          return t;
        }}
        onClose={() => setEditing(false)}
      />
    );
  }

  const t = shown.data;
  return (
    <div className="space-y-4">
      {act.error && <Alert>{act.error.message}</Alert>}
      {notice && <Alert tone="info">{notice}</Alert>}
      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <div className="space-y-3">
          <div className="flex gap-1 text-sm" role="tablist">
            {[false, true].map((a) => (
              <button
                key={String(a)}
                type="button"
                role="tab"
                aria-selected={archived === a}
                onClick={() => {
                  setArchived(a);
                  setSelected(null);
                }}
                className={`rounded-md px-3 py-1.5 ${archived === a ? 'bg-muted font-medium' : 'text-muted-foreground hover:text-foreground'}`}
              >
                {a ? 'Archivados' : 'En uso'}
              </button>
            ))}
          </div>
          {list.isPending && <p className="text-muted-foreground">Cargando…</p>}
          {list.error && <Alert>{list.error.message}</Alert>}
          {list.data?.length === 0 && <p className="text-sm text-muted-foreground">{archived ? 'No hay cuestionarios archivados.' : 'No hay cuestionarios.'}</p>}
          <ul className="space-y-1">
            {list.data?.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  aria-current={selected === p.id ? 'true' : undefined}
                  onClick={() => {
                    setSelected(p.id);
                    setNotice(null);
                  }}
                  className={`w-full rounded-md px-2 py-1.5 text-left text-sm ${selected === p.id ? 'bg-muted font-medium' : 'hover:bg-muted/60'}`}
                >
                  <span className="block truncate">{p.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {p.isPlatform ? 'De la plataforma' : `Versión ${p.version} · ${QUESTIONNAIRE_STATUS_LABELS[p.status].toLowerCase()}`} ·{' '}
                    {p.clientCount === 1 ? '1 cliente' : `${p.clientCount} clientes`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="min-w-0 space-y-4">
          {!selected && (
            <p className="text-muted-foreground">
              Elegí un cuestionario para verlo. El de la plataforma no se edita: hacé una copia para ajustarlo a tu forma de trabajar.
            </p>
          )}
          {selected && shown.isPending && <p className="text-muted-foreground">Cargando…</p>}
          {shown.error && <Alert>{shown.error.message}</Alert>}
          {t && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold">{t.name}</h2>
                  <p className="text-sm text-muted-foreground">
                    {t.isPlatform ? 'Cuestionario de la plataforma' : `Versión ${t.version}`}
                    {t.publishedAt && ` · publicado el ${formatDate(t.publishedAt)}`}
                    {` · ${t.clientCount === 1 ? '1 cliente lo usa' : `${t.clientCount} clientes lo usan`}`}
                  </p>
                  {t.description && <p className="mt-1 text-sm">{t.description}</p>}
                </div>
                {manage && (
                  <div className="flex flex-wrap gap-2">
                    {t.status === 'draft' && (
                      <>
                        <Button variant="outline" onClick={() => setEditing(true)}>
                          Editar
                        </Button>
                        <Button disabled={act.isPending} onClick={() => act.mutate({ action: 'publish', id: t.id })}>
                          Publicar
                        </Button>
                      </>
                    )}
                    {t.status === 'published' && !t.isPlatform && (
                      <Button
                        variant="outline"
                        disabled={act.isPending}
                        onClick={() => (t.draftId ? (setSelected(t.draftId), setEditing(true)) : act.mutate({ action: 'new-version', id: t.id }))}
                      >
                        {t.draftId ? 'Seguir con el borrador' : 'Editar (versión nueva)'}
                      </Button>
                    )}
                    {t.status !== 'retired' && (
                      <Button variant="outline" disabled={act.isPending} onClick={() => act.mutate({ action: 'copy', id: t.id })}>
                        {t.isPlatform ? 'Hacer una copia' : 'Duplicar'}
                      </Button>
                    )}
                    {!t.isPlatform && t.status !== 'retired' && (
                      <Button
                        variant="ghost"
                        disabled={act.isPending}
                        onClick={() => {
                          const msg =
                            t.status === 'draft'
                              ? t.version > 1
                                ? '¿Descartar este borrador? La versión publicada sigue igual.'
                                : '¿Descartar este borrador?'
                              : `¿Archivar «${t.name}»? Las respuestas que ya existen no cambian.`;
                          if (window.confirm(msg)) act.mutate({ action: 'retire', id: t.id });
                        }}
                      >
                        {t.status === 'draft' ? 'Descartar' : 'Archivar'}
                      </Button>
                    )}
                    {t.status === 'retired' && (
                      <Button variant="outline" disabled={act.isPending} onClick={() => act.mutate({ action: 'restore', id: t.id })}>
                        Restaurar
                      </Button>
                    )}
                  </div>
                )}
              </div>
              {t.status === 'draft' && <Badge tone="accent">Borrador: tus clientes todavía no lo reciben</Badge>}
              <ol className="space-y-2">
                {t.questions.map((q, i) => (
                  <li key={q.id} className="rounded-md border bg-card px-3 py-2">
                    <p>
                      {i + 1}. {q.prompt}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {QUESTION_TYPE_LABELS[q.questionType]}
                      {q.questionType === 'scale' && ` del ${q.scaleMin} al ${q.scaleMax}`}
                      {q.options && `: ${q.options.join(', ')}`}
                      {q.isRequired ? ' · obligatoria' : ' · opcional'}
                    </p>
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
