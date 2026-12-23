import { type ClientConsentState, type ConsentDecision, type ConsentDocument, type ConsentKind, CONSENT_KINDS, CONSENT_METHODS, RECORD_CONSENT_KINDS } from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Check, ShieldCheck, ShieldQuestion, ShieldX } from 'lucide-react';
import { Link } from 'react-router';
import { FormField } from '@/components/form-field';
import { celebrate } from '@/components/form/celebrate';
import { ChoiceChips } from '@/components/form/choices';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { useCan } from '@/features/auth/permissions';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { recordKeys, useClientConsents, useConsentDocuments, useDocuments } from './queries';
import { Loading } from '@/components/loading';

/** Último texto publicado de cada tipo. */
function latestPublished(docs: ConsentDocument[] | undefined): Partial<Record<ConsentKind, ConsentDocument>> {
  const out: Partial<Record<ConsentKind, ConsentDocument>> = {};
  for (const d of docs ?? []) {
    if (!d.publishedAt) continue;
    const cur = out[d.kind];
    if (!cur || d.version > cur.version) out[d.kind] = d;
  }
  return out;
}

/** Consentimientos del cliente: lo que autorizó, con qué texto y cuándo. */
export function ConsentsSection({ clientId, editable }: { clientId: string; editable: boolean }) {
  const can = useCan();
  const manage = editable && can('consents.manage');
  const state = useClientConsents(clientId);
  const docs = useConsentDocuments(can('consents.manage'));
  const [recording, setRecording] = useState<ConsentKind | null>(null);
  const latest = latestPublished(docs.data);

  if (state.isPending) return <Loading />;
  if (state.error) return <Alert>{state.error.message}</Alert>;
  const { current, history } = state.data;
  const kinds = Object.keys(CONSENT_KINDS) as ConsentKind[];
  const noTexts = docs.isSuccess && Object.keys(latest).length === 0;

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">Consentimientos</h2>
      {manage && noTexts && (
        <Alert tone="warning">
          Todavía no hay textos de consentimiento publicados.{' '}
          {can('organization.manage') ? (
            <Link to="/app/configuracion/consentimientos" className="text-primary underline">
              Redactalos en Configuración
            </Link>
          ) : (
            'Quien administra la organización los redacta en Configuración.'
          )}
        </Alert>
      )}
      <Card>
        <CardContent className="p-0">
          <ul className="divide-y">
            {kinds.map((kind) => {
              const d = current[kind];
              const doc = latest[kind];
              const outdated = d?.granted && doc && doc.version > d.documentVersion;
              return (
                <li key={kind} className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <span
                      className={cn(
                        'grid size-10 shrink-0 place-items-center rounded-xl',
                        !d ? 'bg-muted text-muted-foreground' : d.granted ? 'bg-accent-soft text-accent-soft-foreground' : 'bg-attention-soft text-attention-soft-foreground',
                      )}
                    >
                      {!d ? <ShieldQuestion aria-hidden className="size-5" /> : d.granted ? <ShieldCheck key="ok" aria-hidden className="animate-check size-5" /> : <ShieldX aria-hidden className="size-5" />}
                    </span>
                    <span className="min-w-0 flex-1 font-medium">
                      {CONSENT_KINDS[kind]}
                      {RECORD_CONSENT_KINDS.includes(kind) && (
                        <span className="ml-1 text-xs font-normal text-muted-foreground">(necesario para el expediente)</span>
                      )}
                    </span>
                    {!d ? <Badge>Sin registrar</Badge> : d.granted ? <Badge tone="primary">Autorizado</Badge> : <Badge tone="danger">No autoriza</Badge>}
                    {outdated && <Badge tone="accent">Hay una versión nueva</Badge>}
                    {manage && doc && recording !== kind && (
                      <Button size="sm" variant="outline" onClick={() => setRecording(kind)}>
                        Registrar
                      </Button>
                    )}
                  </div>
                  {d && (
                    <p className="text-sm text-muted-foreground">
                      {d.documentTitle} (versión {d.documentVersion}) · {CONSENT_METHODS[d.method]} · {formatDateTime(d.decidedAt)}
                      {d.recordedByName ? ` · registró ${d.recordedByName}` : ''}
                    </p>
                  )}
                  {recording === kind && doc && <DecisionForm clientId={clientId} doc={doc} current={d} onDone={() => setRecording(null)} />}
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>

      {history.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Historial</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm">
              {history.map((h) => (
                <li key={h.id}>
                  <span className="text-muted-foreground">{formatDateTime(h.decidedAt)}</span> · {CONSENT_KINDS[h.kind]}:{' '}
                  {h.granted ? 'autorizó' : 'no autorizó'} la versión {h.documentVersion} ({CONSENT_METHODS[h.method].toLowerCase()})
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function DecisionForm({
  clientId,
  doc,
  current,
  onDone,
}: {
  clientId: string;
  doc: ConsentDocument;
  current: ConsentDecision | undefined;
  onDone: () => void;
}) {
  // Lo que ya está registrado para esta versión no se vuelve a registrar.
  const already = (granted: boolean) => current?.consentDocumentId === doc.id && current.granted === granted;
  const qc = useQueryClient();
  const can = useCan();
  const documents = useDocuments(clientId);
  const evidenceOptions = can('records.read') ? (documents.data ?? []).filter((d) => d.category === 'consent') : [];
  const [method, setMethod] = useState<'in_person' | 'paper'>('in_person');
  const [evidence, setEvidence] = useState('');
  const save = useMutation({
    mutationFn: (granted: boolean) =>
      api<ClientConsentState>(`/clients/${clientId}/consents`, {
        method: 'POST',
        body: {
          consentDocumentId: doc.id,
          granted,
          method,
          evidenceDocumentId: evidence || null,
        },
      }),
    onSuccess: (state, granted) => {
      qc.setQueryData(recordKeys.consents(clientId), state);
      celebrate({ title: granted ? 'Consentimiento registrado' : 'Quedó registrado que no autoriza', description: doc.title });
      onDone();
    },
  });

  return (
    <div className="animate-pop space-y-4 rounded-xl bg-muted/50 p-4 sm:ml-[3.25rem]">
      {save.error && <Alert>{save.error.message}</Alert>}
      <details className="text-sm">
        <summary className="cursor-pointer text-primary">
          Leer el texto: {doc.title} (versión {doc.version})
        </summary>
        <div className="mt-2 max-h-72 overflow-y-auto whitespace-pre-line rounded-md bg-muted p-3">{doc.bodyMd}</div>
      </details>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id={`method-${doc.kind}`} label="Cómo lo dio" group>
          <ChoiceChips<'in_person' | 'paper'>
            name={`method-${doc.kind}`}
            options={[
              { value: 'in_person', label: CONSENT_METHODS.in_person },
              { value: 'paper', label: CONSENT_METHODS.paper },
            ]}
            value={method}
            onChange={(m) => m && setMethod(m)}
          />
        </FormField>
        {evidenceOptions.length > 0 && (
          <FormField id={`evidence-${doc.kind}`} label="Documento firmado (opcional)">
            <Select id={`evidence-${doc.kind}`} value={evidence} onChange={(e) => setEvidence(e.target.value)}>
              <option value="">Ninguno</option>
              {evidenceOptions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </Select>
          </FormField>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        Registrá lo que el cliente decidió después de leer el texto. Queda en la bitácora con la fecha y quién lo anotó.
        {(already(true) || already(false)) && ` Ya está registrado que ${already(true) ? 'autoriza' : 'no autoriza'} esta versión.`}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={onDone}>
          Cancelar
        </Button>
        <Button variant="outline" disabled={save.isPending || already(false)} onClick={() => save.mutate(false)}>
          No autoriza
        </Button>
        <Button disabled={save.isPending || already(true)} onClick={() => save.mutate(true)}>
          <Check aria-hidden className="size-4" />
          Autoriza
        </Button>
      </div>
    </div>
  );
}

/**
 * Avisos arriba de la ficha: alergias e intolerancias activas y
 * consentimientos que faltan para llevar el expediente. No bloquean nada.
 */
export function RecordAlerts({ clientId }: { clientId: string }) {
  const can = useCan();
  const consents = useClientConsents(clientId);
  const missing = consents.data ? RECORD_CONSENT_KINDS.filter((k) => !consents.data.current[k]?.granted) : [];
  if (!missing.length) return null;
  return (
    <Alert tone="warning">
      Falta el consentimiento de {missing.map((k) => CONSENT_KINDS[k].toLowerCase()).join(' y ')}.
      {can('consents.manage') ? ' Registralo en la pestaña Consentimientos antes de seguir llenando el expediente.' : ''}
    </Alert>
  );
}
