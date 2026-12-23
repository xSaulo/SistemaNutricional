import { type DataRequest, DATA_REQUEST_STATUS_LABELS, DATA_REQUEST_TYPE_TEAM_LABELS, dataRequestUpdateSchema } from '@sn/shared';
import { type FormEvent, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Link } from 'react-router';
import { celebrate } from '@/components/form/celebrate';
import { EmptyState } from '@/components/empty-state';
import { FilterPills } from '@/components/filter-pills';
import { FormField } from '@/components/form-field';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Initials } from '@/components/ui/avatar';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { requestTone } from '@/features/privacy/privacy-parts';
import { useDataRequests, useUpdateDataRequest } from '@/features/privacy/queries';
import { fieldErrorsOf } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { Loading } from '@/components/loading';
import { DataPanel, PanelFooter, PanelToolbar } from '@/components/data-panel';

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
    update.mutate(
      { id: r.id, body: parsed.data },
      {
        onSuccess: () => {
          celebrate({ title: 'Solicitud actualizada' });
          setClosing(false);
        },
        onError: (err) => setErrors(fieldErrorsOf(err)),
      },
    );
  }

  return (
    <li className="space-y-3 p-4 text-sm sm:p-5">
      <div className="flex flex-wrap items-start gap-3">
        <Initials name={r.clientName ?? 'Cliente'} className={r.overdue ? 'bg-attention text-attention-foreground' : undefined} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">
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
      {r.resolutionNotes && <p className="whitespace-pre-line rounded-lg bg-muted px-4 py-3">{r.resolutionNotes}</p>}
      {update.error && !closing && <Alert>{update.error.message}</Alert>}
      {open && !closing && (
        <div className="flex flex-wrap gap-2">
          {r.status === 'received' && (
            <Button
              size="sm"
              variant="outline"
              disabled={update.isPending}
              onClick={() => update.mutate({ id: r.id, body: { status: 'in_progress', resolutionNotes: null } })}
            >
              Marcar en proceso
            </Button>
          )}
          <Button size="sm" onClick={() => setClosing(true)}>
            Cerrar
          </Button>
        </div>
      )}
      {closing && (
        <form className="space-y-3 rounded-lg border bg-muted/40 p-4" onSubmit={close} noValidate>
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
    <div className="space-y-6">
      <PageHeader title="Solicitudes de datos" description="Lo que piden los clientes sobre sus datos personales. Las abiertas van por fecha límite." />
      <DataPanel label="Solicitudes">
        <PanelToolbar>
          <FilterPills
            options={[
              ['open', 'Abiertas'],
              ['closed', 'Cerradas'],
            ]}
            value={state}
            onChange={setState}
            label="Qué solicitudes ver"
          />
        </PanelToolbar>
        {list.error && <Alert className="m-3">{list.error.message}</Alert>}
        {list.isPending ? (
          <Loading className="p-4" />
        ) : items.length === 0 ? (
          <EmptyState
            className="border-0 shadow-none"
            icon={ShieldCheck}
            title={state === 'open' ? 'Sin solicitudes abiertas' : 'Sin solicitudes cerradas'}
            description="Aquí llegan los pedidos de tus clientes sobre sus datos: verlos, corregirlos o borrarlos."
          />
        ) : (
          <ul className="divide-y">
            {items.map((r) => (
              <RequestRow key={r.id} r={r} />
            ))}
          </ul>
        )}
        {items.length > 0 && (
          <PanelFooter>
            <span>{items.length === 1 ? '1 solicitud' : `${items.length} solicitudes`}</span>
            {list.hasNextPage && (
              <Button variant="outline" size="sm" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
                Ver más
              </Button>
            )}
          </PanelFooter>
        )}
      </DataPanel>
    </div>
  );
}
