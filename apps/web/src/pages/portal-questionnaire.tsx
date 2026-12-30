import { type AnswerValue, type QuestionnaireResponse, sentence } from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { celebrate } from '@/components/form/celebrate';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AnswerForm, AnswersList, StatusBadge, weekLabel } from '@/features/questionnaires/answers';
import { questionnaireKeys, usePortalQuestionnaire, usePortalQuestionnaireHistory, usePortalQuestionnaireResponse } from '@/features/questionnaires/queries';
import { api, fieldErrorsOf } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { Loading } from '@/components/loading';
import { PortalHeader } from '@/components/portal-header';
import { ClipboardCheck } from 'lucide-react';

/** Cuestionario semanal en el portal: el de esta semana y los anteriores. */
export function PortalQuestionnairePage() {
  const qc = useQueryClient();
  const data = usePortalQuestionnaire();
  const [editing, setEditing] = useState(false);
  const [sent, setSent] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const submit = useMutation({
    mutationFn: ({ id, answers }: { id: string; answers: Array<{ questionId: string; value: AnswerValue }> }) =>
      api<QuestionnaireResponse>(`/portal/questionnaire/responses/${id}`, { method: 'PUT', body: { answers } }),
    onSuccess: (r) => {
      celebrate(
        editing
          ? { title: 'Respuestas corregidas' }
          : { title: '¡Gracias por contestar!', description: `Tu equipo ya puede ver cómo te fue en la ${weekLabel(r.periodStart).toLowerCase()}.`, big: true },
      );
      setEditing(false);
      setSent(true);
      return Promise.all([qc.invalidateQueries({ queryKey: questionnaireKeys.portal }), qc.invalidateQueries({ queryKey: questionnaireKeys.portalHistory })]);
    },
  });

  const p = data.data;
  const current = p?.current ?? null;
  const answering = current && (current.status === 'pending' || editing);

  return (
    <div className="space-y-4">
      <PortalHeader icon={ClipboardCheck} tone="bg-info-soft text-info-soft-foreground" title="Cuestionario semanal" description="Contale a tu profesional cómo te fue en la semana." />
      {data.error && <Alert>No pudimos cargar tu cuestionario. Probá de nuevo en un momento.</Alert>}
      {data.isPending && <Loading />}
      {sent && !answering && <Alert tone="info">¡Gracias! Tu profesional ya puede ver tus respuestas.</Alert>}

      {p && !current && (
        <Card>
          <CardContent className="space-y-1 py-6 text-sm">
            <p>No tenés un cuestionario por contestar.</p>
            {p.nextSendAt ? (
              <p className="text-muted-foreground">{sentence(`El próximo te llega el ${formatDateTime(p.nextSendAt)}`)}</p>
            ) : (
              !p.hasSchedule && <p className="text-muted-foreground">Tu profesional todavía no te ha programado el cuestionario semanal.</p>
            )}
          </CardContent>
        </Card>
      )}

      {current && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>{weekLabel(current.periodStart)}</CardTitle>
              <StatusBadge status={current.status} />
            </div>
            <p className="text-sm text-muted-foreground">
              {current.status === 'pending'
                ? `Tenés hasta el ${formatDateTime(current.dueAt)} para contestarlo.`
                : `${sentence(`Lo contestaste el ${formatDateTime(current.submittedAt)}`)} ${sentence(`Podés corregirlo hasta el ${formatDateTime(current.dueAt)}`)}`}
            </p>
          </CardHeader>
          <CardContent>
            {answering ? (
              <AnswerForm
                key={`${current.id}-${editing}`}
                response={current}
                pending={submit.isPending}
                serverError={submit.error?.message}
                serverFields={fieldErrorsOf(submit.error)}
                onSubmit={(answers) => submit.mutate({ id: current.id, answers })}
                onCancel={editing ? () => setEditing(false) : undefined}
              />
            ) : (
              <div className="space-y-4">
                <AnswersList response={current} />
                {current.editable && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setSent(false);
                      setEditing(true);
                    }}
                  >
                    Corregir respuestas
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <div className="pt-2">
        <Button variant="outline" className="w-full" onClick={() => setShowHistory((v) => !v)}>
          {showHistory ? 'Ocultar los anteriores' : 'Ver los cuestionarios anteriores'}
        </Button>
      </div>
      {showHistory && <PortalHistory />}
    </div>
  );
}

function PortalHistory() {
  const list = usePortalQuestionnaireHistory();
  const [open, setOpen] = useState<string | null>(null);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div className="space-y-2">
      {list.error && <Alert>{list.error.message}</Alert>}
      {list.data && items.length === 0 && <p className="text-sm text-muted-foreground">Todavía no hay cuestionarios anteriores.</p>}
      {items.map((r) => (
        <Card key={r.id}>
          <button
            type="button"
            className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left text-sm disabled:cursor-default"
            aria-expanded={open === r.id}
            disabled={r.status !== 'submitted'}
            onClick={() => setOpen(open === r.id ? null : r.id)}
          >
            <span className="font-medium">{weekLabel(r.periodStart)}</span>
            <StatusBadge status={r.status} />
          </button>
          {open === r.id && <PortalResponseDetail id={r.id} />}
        </Card>
      ))}
      {list.hasNextPage && (
        <Button variant="outline" className="w-full" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
          {list.isFetchingNextPage ? 'Cargando…' : 'Ver más'}
        </Button>
      )}
    </div>
  );
}

function PortalResponseDetail({ id }: { id: string }) {
  const r = usePortalQuestionnaireResponse(id);
  return (
    <CardContent>
      {r.isPending && <Loading />}
      {r.error && <Alert>{r.error.message}</Alert>}
      {r.data && <AnswersList response={r.data} />}
    </CardContent>
  );
}

/** Aviso en el inicio del portal cuando hay un cuestionario por contestar. */
export function PendingQuestionnaireNotice() {
  const data = usePortalQuestionnaire();
  const c = data.data?.current;
  if (!c || c.status !== 'pending') return null;
  return (
    <Alert tone="warning">
      Tenés el cuestionario de la semana por contestar (hasta el {formatDateTime(c.dueAt)}).{' '}
      <Link to="/portal/cuestionario" className="font-medium underline">
        Contestarlo
      </Link>
    </Alert>
  );
}
