import {
  type DataExport,
  DATA_EXPORT_STATUS_LABELS,
  type DataRequest,
  DATA_REQUEST_STATUS_LABELS,
  DATA_REQUEST_TYPE_LABELS,
  DATA_REQUEST_TYPE_TEAM_LABELS,
  DATA_REQUEST_TYPES,
  dataRequestCreateSchema,
  type DataRequestType,
  PRIVACY_RULES,
} from '@sn/shared';
import { type FormEvent, useState } from 'react';
import { Ban, Eye, LoaderCircle, type LucideIcon, PackageOpen, PencilLine, Send, Trash2 } from 'lucide-react';
import { FormField } from '@/components/form-field';
import { celebrate } from '@/components/form/celebrate';
import { ChoiceTiles } from '@/components/form/choices';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { fieldErrorsOf } from '@/lib/api';
import { formatBytes, formatDate, formatDateTime } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { exportFileUrl, type PrivacyOwner, useClientRequests, useCreateRequest, useExports, useRequestExport } from './queries';

const REQUEST_LOOK: Record<DataRequestType, { icon: LucideIcon; tone: string }> = {
  access: { icon: Eye, tone: 'bg-info-soft text-info-soft-foreground' },
  rectification: { icon: PencilLine, tone: 'bg-secondary text-primary' },
  deletion: { icon: Trash2, tone: 'bg-attention-soft text-attention-soft-foreground' },
  portability: { icon: PackageOpen, tone: 'bg-violet-soft text-violet-soft-foreground' },
  consent_revocation: { icon: Ban, tone: 'bg-warning-soft text-warning-soft-foreground' },
};

function exportTone(s: DataExport['status']) {
  return s === 'ready' ? 'primary' : s === 'failed' ? 'danger' : 'neutral';
}

export function requestTone(r: Pick<DataRequest, 'status' | 'overdue'>) {
  if (r.overdue) return 'danger' as const;
  if (r.status === 'resolved') return 'primary' as const;
  if (r.status === 'in_progress') return 'accent' as const;
  return 'neutral' as const;
}

/** Pedir y descargar la exportación de los datos de un cliente. */
export function ExportsCard({ owner }: { owner: PrivacyOwner }) {
  const exports = useExports(owner);
  const request = useRequestExport(owner);
  const portal = owner.kind === 'portal';
  const busy = exports.data?.some((e) => e.status === 'pending' || e.status === 'processing');

  return (
    <Card>
      <CardHeader>
        <CardTitle>{portal ? 'Descargar mis datos' : 'Exportar los datos'}</CardTitle>
        <CardDescription>
          {portal ? 'Un archivo ZIP con todos tus datos' : 'Un archivo ZIP con todos los datos del cliente'}: expediente, mediciones, planes,
          rutinas, cuestionarios, citas y documentos. Se prepara en un par de minutos y se puede descargar durante {PRIVACY_RULES.exportTtlDays} días.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {request.error && <Alert>{request.error.message}</Alert>}
        <Button disabled={request.isPending || busy} onClick={() => request.mutate()}>
          {busy ? 'Preparando el archivo…' : portal ? 'Preparar mis datos' : 'Preparar la exportación'}
        </Button>
        {exports.error && <Alert>{exports.error.message}</Alert>}
        {exports.data && exports.data.length > 0 && (
          <ul className="divide-y text-sm">
            {exports.data.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p>
                    Pedida el {formatDateTime(e.createdAt)}
                    {!portal && e.requestedFrom === 'portal' && ' por el cliente'}
                  </p>
                  {e.status === 'ready' && e.expiresAt && (
                    <p className="text-muted-foreground">
                      {e.sizeBytes != null && `${formatBytes(e.sizeBytes)} · `}se puede descargar hasta el {formatDateTime(e.expiresAt)}
                    </p>
                  )}
                </div>
                <Badge tone={exportTone(e.status)}>{DATA_EXPORT_STATUS_LABELS[e.status]}</Badge>
                {e.status === 'ready' && (
                  <a className={buttonVariants({ size: 'sm', variant: 'outline' })} href={exportFileUrl(owner, e.id)} download>
                    Descargar
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** Formulario para una solicitud nueva (el cliente o el equipo en su nombre). */
export function RequestForm({ owner, onDone }: { owner: PrivacyOwner; onDone?: () => void }) {
  const create = useCreateRequest(owner);
  const portal = owner.kind === 'portal';
  const [requestType, setRequestType] = useState<DataRequestType | ''>('');
  const [details, setDetails] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sent, setSent] = useState(false);
  const labels = portal ? DATA_REQUEST_TYPE_LABELS : DATA_REQUEST_TYPE_TEAM_LABELS;

  function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = dataRequestCreateSchema.safeParse({ requestType: requestType || undefined, details });
    if (!parsed.success) return setErrors(zodFieldErrors(parsed.error));
    setErrors({});
    create.mutate(parsed.data, {
      onSuccess: () => {
        setRequestType('');
        setDetails('');
        setSent(true);
        celebrate({ title: portal ? 'Solicitud enviada' : 'Solicitud registrada', description: portal ? `Te respondemos en ${PRIVACY_RULES.responseBusinessDays} días hábiles como máximo.` : undefined });
        onDone?.();
      },
      onError: (err) => setErrors(fieldErrorsOf(err)),
    });
  }

  return (
    <form className="space-y-4" onSubmit={submit} noValidate>
      {sent && (
        <Alert tone="info">
          {portal
            ? `Recibimos tu solicitud. Te respondemos en ${PRIVACY_RULES.responseBusinessDays} días hábiles como máximo.`
            : 'Quedó registrada la solicitud.'}
        </Alert>
      )}
      {create.error && !Object.keys(fieldErrorsOf(create.error)).length && <Alert>{create.error.message}</Alert>}
      <FormField id="dr-type" label={portal ? '¿Qué querés pedir?' : 'Tipo de solicitud'} group error={errors.requestType}>
        <ChoiceTiles
          name="dr-type"
          size="sm"
          columns="sm:grid-cols-2"
          invalid={!!errors.requestType}
          options={DATA_REQUEST_TYPES.map((t) => {
            const [label, more] = labels[t].split(' (');
            return { value: t, label: label ?? labels[t], description: more?.replace(/\)$/, ''), ...REQUEST_LOOK[t] };
          })}
          value={requestType}
          onChange={setRequestType}
        />
      </FormField>
      <FormField
        id="dr-details"
        label={requestType === 'rectification' ? 'Qué dato hay que corregir' : 'Detalle (opcional)'}
        error={errors.details}
      >
        <Textarea
          id="dr-details"
          rows={3}
          maxLength={2000}
          value={details}
          placeholder={portal ? 'Contanos lo que necesitás.' : 'Cómo llegó y qué pide el cliente.'}
          onChange={(e) => setDetails(e.target.value)}
        />
      </FormField>
      {requestType === 'deletion' && portal && (
        <p className="text-sm text-muted-foreground">
          Puede que algunos datos del expediente se deban conservar; tu profesional te explica qué se puede borrar.
        </p>
      )}
      <Button type="submit" disabled={create.isPending}>
        {create.isPending ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Send className="size-4" aria-hidden />}
        {portal ? 'Enviar la solicitud' : 'Registrar la solicitud'}
      </Button>
    </form>
  );
}

/** Una solicitud, como la ve el cliente o en la ficha. */
export function RequestSummary({ r, portal }: { r: DataRequest; portal: boolean }) {
  return (
    <li className="space-y-1 py-3 text-sm">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium">{(portal ? DATA_REQUEST_TYPE_LABELS : DATA_REQUEST_TYPE_TEAM_LABELS)[r.requestType]}</p>
          <p className="text-muted-foreground">
            Recibida el {formatDate(r.receivedAt)}
            {r.resolvedAt ? ` · cerrada el ${formatDate(r.resolvedAt)}` : ` · respuesta a más tardar el ${formatDate(r.dueOn)}`}
          </p>
        </div>
        <Badge tone={requestTone(r)}>{r.overdue ? 'Atrasada' : DATA_REQUEST_STATUS_LABELS[r.status]}</Badge>
      </div>
      {r.details && <p className="whitespace-pre-line">{r.details}</p>}
      {r.resolutionNotes && (
        <p className="whitespace-pre-line rounded-md bg-muted px-3 py-2">
          <span className="font-medium">Respuesta: </span>
          {r.resolutionNotes}
        </p>
      )}
    </li>
  );
}

/** Solicitudes de un cliente con el formulario para una nueva. */
export function RequestsCard({ owner }: { owner: PrivacyOwner }) {
  const list = useClientRequests(owner);
  const portal = owner.kind === 'portal';
  return (
    <Card>
      <CardHeader>
        <CardTitle>{portal ? 'Solicitudes sobre mis datos' : 'Solicitudes sobre sus datos'}</CardTitle>
        <CardDescription>
          {portal
            ? 'Podés pedir ver, corregir, llevarte o borrar tus datos, o retirar un consentimiento.'
            : `Las que pide el cliente en el portal y las que llegan por otro medio. Se responden en ${PRIVACY_RULES.responseBusinessDays} días hábiles.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <RequestForm owner={owner} />
        {list.error && <Alert>{list.error.message}</Alert>}
        {list.data && list.data.length > 0 && (
          <ul className="divide-y border-t">
            {list.data.map((r) => (
              <RequestSummary key={r.id} r={r} portal={portal} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
