import {
  AI_DISCLAIMER,
  AI_RULES,
  AI_SOURCE_LABELS,
  AI_SUMMARY_STATUSES,
  type AiStatus,
  type AiSummary,
  type AiSummaryPage,
  aiSummaryUpdateSchema,
  parseAiText,
} from '@sn/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { formatDate, formatDateTime } from '@/lib/format';

const aiKey = (clientId: string) => ['client', clientId, 'ai'] as const;

function useAiStatus(clientId: string) {
  return useQuery({ queryKey: [...aiKey(clientId), 'status'], queryFn: () => api<AiStatus>(`/clients/${clientId}/ai/status`) });
}

function useSummaries(clientId: string, includeDiscarded: boolean) {
  return useInfiniteQuery({
    queryKey: [...aiKey(clientId), 'summaries', includeDiscarded],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams();
      if (includeDiscarded) q.set('includeDiscarded', 'true');
      if (pageParam) q.set('cursor', pageParam);
      const s = q.toString();
      return api<AiSummaryPage>(`/clients/${clientId}/ai/summaries${s ? `?${s}` : ''}`);
    },
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** Texto de la IA dibujado sin HTML: títulos, viñetas y párrafos. */
function AiText({ source }: { source: string }) {
  return (
    <div className="space-y-2 text-sm">
      {parseAiText(source).map((b, i) =>
        b.type === 'heading' ? (
          <h4 key={i} className="pt-1 font-semibold">
            {b.text}
          </h4>
        ) : b.type === 'list' ? (
          <ul key={i} className="list-disc space-y-1 pl-5">
            {b.items.map((item, j) => (
              <li key={j}>{item}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{b.text}</p>
        ),
      )}
    </div>
  );
}

/** Pestaña «Apoyo IA» de la ficha: pedir un resumen de avance y revisar los borradores. */
export function AiSection({ clientId, editable }: { clientId: string; editable: boolean }) {
  const qc = useQueryClient();
  const status = useAiStatus(clientId);
  const [days, setDays] = useState<number>(AI_RULES.defaultDays);
  const [showDiscarded, setShowDiscarded] = useState(false);
  const summaries = useSummaries(clientId, showDiscarded);
  const generate = useMutation({
    mutationFn: () => api<AiSummary>(`/clients/${clientId}/ai/progress-summary`, { method: 'POST', body: { days } }),
    onSettled: () => qc.invalidateQueries({ queryKey: aiKey(clientId) }),
  });

  const s = status.data;
  const blocked = !s ? null : !s.enabled ? 'off' : !s.consent ? 'consent' : s.usedThisMonth >= s.monthlyLimit ? 'limit' : null;
  const items = summaries.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Resumen de avance con IA</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Prepara un borrador para la próxima consulta con las mediciones, el cumplimiento y el cuestionario del período. A la IA no le llegan el
            nombre, la cédula, el contacto ni las fechas del cliente.
          </p>
          {status.isError && <Alert>{status.error.message}</Alert>}
          {blocked === 'off' && <Alert tone="info">El apoyo con IA no está activado en esta instalación.</Alert>}
          {blocked === 'consent' && (
            <Alert tone="warning">
              Hace falta el consentimiento del cliente para el apoyo con inteligencia artificial. Registralo en la pestaña «Consentimientos» y
              aparece el botón.
            </Alert>
          )}
          {blocked === 'limit' && s && (
            <Alert tone="info">La organización ya usó los {s.monthlyLimit} pedidos de este mes. El contador vuelve a cero el primer día del mes.</Alert>
          )}
          {s && editable && !blocked && (
            <div className="flex flex-wrap items-end gap-3">
              <label className="space-y-1 text-sm">
                <span className="block font-medium">Período</span>
                <Select value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-40">
                  {AI_RULES.periods.map((d) => (
                    <option key={d} value={d}>
                      Últimos {d} días
                    </option>
                  ))}
                </Select>
              </label>
              <Button onClick={() => generate.mutate()} disabled={generate.isPending}>
                {generate.isPending ? 'Preparando el borrador…' : 'Preparar borrador'}
              </Button>
              <span className="text-xs text-muted-foreground">
                {s.usedThisMonth} de {s.monthlyLimit} pedidos este mes
              </span>
            </div>
          )}
          {generate.isError && <Alert>{generate.error.message}</Alert>}
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
        <h3 className="font-semibold">Borradores</h3>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showDiscarded} onChange={(e) => setShowDiscarded(e.target.checked)} />
          Ver descartados
        </label>
      </div>
      {summaries.isError && <Alert>{summaries.error.message}</Alert>}
      {summaries.isSuccess && !items.length && <p className="text-sm text-muted-foreground">Todavía no hay borradores.</p>}
      {items.map((item) => (
        <SummaryCard key={item.id} clientId={clientId} summary={item} editable={editable} />
      ))}
      {summaries.hasNextPage && (
        <Button variant="outline" onClick={() => summaries.fetchNextPage()} disabled={summaries.isFetchingNextPage}>
          Ver más
        </Button>
      )}
    </div>
  );
}

function SummaryCard({ clientId, summary, editable }: { clientId: string; summary: AiSummary; editable: boolean }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(summary.contentMd);
  const [error, setError] = useState<string | null>(null);
  const base = `/clients/${clientId}/ai/summaries/${summary.id}`;
  const done = () => qc.invalidateQueries({ queryKey: aiKey(clientId) });
  const save = useMutation({
    mutationFn: (contentMd: string) => api<AiSummary>(base, { method: 'PATCH', body: { contentMd } }),
    onSuccess: () => {
      setEditing(false);
      return done();
    },
  });
  const review = useMutation({ mutationFn: () => api<AiSummary>(`${base}/review`, { method: 'POST' }), onSuccess: done });
  const discard = useMutation({ mutationFn: () => api<AiSummary>(`${base}/discard`, { method: 'POST' }), onSuccess: done });
  const failure = save.error ?? review.error ?? discard.error;
  const active = summary.status !== 'discarded';

  return (
    <Card className={active ? undefined : 'opacity-70'}>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle className="text-base">
            Avance {summary.periodFrom && summary.periodTo ? `del ${formatDate(summary.periodFrom)} al ${formatDate(summary.periodTo)}` : ''}
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            {formatDateTime(summary.createdAt)}
            {summary.createdByName ? ` · pedido por ${summary.createdByName}` : ''}
            {summary.sources.length ? ` · con ${summary.sources.map((x) => (AI_SOURCE_LABELS[x] ?? x).toLowerCase()).join(', ')}` : ''}
          </p>
        </div>
        <div className="flex gap-2">
          {summary.edited && <Badge>Corregido</Badge>}
          <Badge tone={summary.status === 'reviewed' ? 'primary' : summary.status === 'discarded' ? 'danger' : 'accent'}>
            {AI_SUMMARY_STATUSES[summary.status]}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {summary.status === 'draft' && <Alert tone="info">{AI_DISCLAIMER}</Alert>}
        {summary.status === 'reviewed' && summary.reviewedByName && (
          <p className="text-xs text-muted-foreground">
            Revisado por {summary.reviewedByName} el {formatDateTime(summary.reviewedAt)}
          </p>
        )}
        {editing ? (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = aiSummaryUpdateSchema.safeParse({ contentMd: text });
              if (!parsed.success) {
                setError(parsed.error.issues[0]?.message ?? 'Revisá el texto.');
                return;
              }
              setError(null);
              save.mutate(parsed.data.contentMd);
            }}
          >
            <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={14} maxLength={AI_RULES.contentMax} />
            <p className="text-xs text-muted-foreground">Usá «## » para los títulos y «- » para las viñetas.</p>
            {error && <Alert>{error}</Alert>}
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={save.isPending}>
                Guardar
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setText(summary.contentMd);
                  setEditing(false);
                }}
              >
                Cancelar
              </Button>
            </div>
          </form>
        ) : (
          <AiText source={summary.contentMd} />
        )}
        {failure && <Alert>{failure.message}</Alert>}
        {editable && active && !editing && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
              Corregir
            </Button>
            {summary.status === 'draft' && (
              <Button size="sm" onClick={() => review.mutate()} disabled={review.isPending}>
                Marcar como revisado
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => discard.mutate()} disabled={discard.isPending}>
              Descartar
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
