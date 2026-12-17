import { type DataRequest, DATA_REQUEST_STATUS_LABELS, DATA_REQUEST_TYPE_TEAM_LABELS, dataRequestUpdateSchema } from '@sn/shared';
import { type FormEvent, useState } from 'react';
import { Link } from 'react-router';
import { FormField } from '@/components/form-field';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { requestTone } from '@/features/privacy/privacy-parts';
import { useDataRequests, useUpdateDataRequest } from '@/features/privacy/queries';
import { fieldErrorsOf } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';

function RequestRow({ r }: { r: DataRequest }) {
  const update = useUpdateDataRequest();
  const [closing, setClosing] = useState(false);
  const [status, setStatus] = useState<'resolved' | 'rejected'>('resolved');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const open = r.status === 'received' || r.status === 'in_progress';

  function close(e: FormEvent) {
    e.preventDefault();
    const parsed = dataRequestUpdateSchema.safeParse({ status, resolutionNotes: notes });
    if (!parsed.success) return setErrors(zodFieldErrors(parsed.error));
    update.mutate({ id: r.id, body: parsed.data }, { onSuccess: () => setClosing(false), onError: (err) => setErrors(fieldErrorsOf(err)) });
  }

  return (
    <li className="space-y-2 py-4 text-sm">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            <Link className="underline-offset-2 hover:underline" to={`/app/clientes/${r.clientId}?seccion=privacidad`}>
              {r.clientName ?? 'Cliente'}
            </Link>
            {' · '}
            {DATA_REQUEST_TYPE_TEAM_LABELS[r.requestType]}
          </p>
          <p className="text-muted-foreground">
            {r.channel === 'portal' ? 'Desde el portal' : 'Registrada por el equipo'} el {formatDate(r.receivedAt)}
            {open ? ` · vence el ${formatDate(r.dueOn)}` : r.resolvedAt ? ` · cerrada el ${formatDate(r.resolvedAt)}` : ''}
          </p>
        </div>
        <Badge tone={requestTone(r)}>{r.overdue ? 'Atrasada' : DATA_REQUEST_STATUS_LABELS[r.status]}</Badge>
      </div>
      {r.details && <p className="whitespace-pre-line">{r.details}</p>}
      {r.resolutionNotes && <p className="whitespace-pre-line rounded-md bg-muted px-3 py-2">{r.resolutionNotes}</p>}
      {update.error && !closing && <Alert>{update.error.message}</Alert>}
      {open && !closing && (
        <div className="flex flex-wrap gap-2">
          {r.status === 'received' && (
            <Button size="sm" variant="outline" disabled={update.isPending} onClick={() => update.mutate({ id: r.id, body: { status: 'in_progress', resolutionNotes: null } })}>
              Marcar en proceso
            </Button>
          )}
          <Button size="sm" onClick={() => setClosing(true)}>
            Cerrar
          </Button>
        </div>
      )}
      {closing && (
        <form className="space-y-3 rounded-md border p-3" onSubmit={close} noValidate>
          <FormField id={`st-${r.id}`} label="Resultado">
            <Select id={`st-${r.id}`} value={status} onChange={(e) => setStatus(e.target.value as 'resolved' | 'rejected')}>
              <option value="resolved">Resuelta</option>
              <option value="rejected">Rechazada</option>
            </Select>
          </FormField>
          <FormField id={`notes-${r.id}`} label="Respuesta para el cliente" error={errors.resolutionNotes}>
            <Textarea id={`notes-${r.id}`} rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>
          {update.error && !Object.keys(fieldErrorsOf(update.error)).length && <Alert>{update.error.message}</Alert>}
          <div className="flex gap-2">
            <Button size="sm" type="submit" disabled={update.isPending}>
              Guardar y avisar al cliente
            </Button>
            <Button size="sm" variant="ghost" type="button" onClick={() => setClosing(false)}>
              Volver
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}

/** Solicitudes de los clientes sobre sus datos (acceso, corrección, supresión…). */
export function DataRequestsPage() {
  const [state, setState] = useState<'open' | 'closed'>('open');
  const list = useDataRequests(state);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Solicitudes de datos"
        description="Lo que piden los clientes sobre sus datos personales. Las abiertas van por fecha límite."
      />
      <div className="flex gap-1 border-b" role="tablist">
        {(['open', 'closed'] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={state === s}
            onClick={() => setState(s)}
            className={cn('border-b-2 px-3 py-2 text-sm', state === s ? 'border-primary font-medium' : 'border-transparent text-muted-foreground hover:text-foreground')}
          >
            {s === 'open' ? 'Abiertas' : 'Cerradas'}
          </button>
        ))}
      </div>
      {list.error && <Alert>{list.error.message}</Alert>}
      <Card>
        <CardContent>
          {list.isPending ? (
            <p className="py-4 text-sm text-muted-foreground">Cargando…</p>
          ) : items.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">{state === 'open' ? 'No hay solicitudes abiertas.' : 'Todavía no hay solicitudes cerradas.'}</p>
          ) : (
            <ul className="divide-y">
              {items.map((r) => (
                <RequestRow key={r.id} r={r} />
              ))}
            </ul>
          )}
          {list.hasNextPage && (
            <Button variant="outline" size="sm" className="mb-4" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
              Ver más
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
