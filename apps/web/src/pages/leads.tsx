import { type Lead, LEAD_STATUS_LABELS, LEAD_STATUSES, leadConvertSchema, type LeadStatus, splitFullName } from '@sn/shared';
import { type FormEvent, useState } from 'react';
import { Link } from 'react-router';
import { FormField } from '@/components/form-field';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useCan } from '@/features/auth/permissions';
import { useConvertLead, useLeads, useSetLeadStatus } from '@/features/site/queries';
import { fieldErrorsOf } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';

const TONE: Record<LeadStatus, 'primary' | 'neutral' | 'accent' | 'danger'> = {
  new: 'primary',
  contacted: 'accent',
  converted: 'neutral',
  discarded: 'neutral',
};

function ConvertForm({ lead, onDone }: { lead: Lead; onDone: () => void }) {
  const convert = useConvertLead();
  const [name, setName] = useState(splitFullName(lead.fullName));
  const [local, setLocal] = useState<Record<string, string>>({});
  const errors = { ...fieldErrorsOf(convert.error), ...local };

  function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = leadConvertSchema.safeParse(name);
    if (!parsed.success) return setLocal(zodFieldErrors(parsed.error));
    setLocal({});
    convert.mutate({ id: lead.id, body: parsed.data }, { onSuccess: onDone });
  }

  return (
    <form className="space-y-3 rounded-md border p-3" onSubmit={submit} noValidate>
      <p className="text-muted-foreground">Se crea como prospecto con el correo y el teléfono de la solicitud. Revisá cómo se reparte el nombre.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`fn-${lead.id}`} label="Nombre" error={errors.firstName}>
          <Input id={`fn-${lead.id}`} maxLength={80} value={name.firstName} onChange={(e) => setName((n) => ({ ...n, firstName: e.target.value }))} />
        </FormField>
        <FormField id={`ln-${lead.id}`} label="Apellidos" error={errors.lastName}>
          <Input id={`ln-${lead.id}`} maxLength={80} value={name.lastName} onChange={(e) => setName((n) => ({ ...n, lastName: e.target.value }))} />
        </FormField>
      </div>
      {convert.error && !Object.keys(fieldErrorsOf(convert.error)).length && <Alert>{convert.error.message}</Alert>}
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={convert.isPending}>
          Crear cliente
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={onDone}>
          Volver
        </Button>
      </div>
    </form>
  );
}

function LeadRow({ lead }: { lead: Lead }) {
  const can = useCan();
  const setStatus = useSetLeadStatus();
  const [converting, setConverting] = useState(false);
  const open = lead.status !== 'converted';

  return (
    <li className="space-y-2 py-4 text-sm">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            {lead.convertedClientId ? (
              <Link className="underline-offset-2 hover:underline" to={`/app/clientes/${lead.convertedClientId}`}>
                {lead.fullName}
              </Link>
            ) : (
              lead.fullName
            )}
            {lead.serviceName && <span className="font-normal text-muted-foreground"> · {lead.serviceName}</span>}
          </p>
          <p className="text-muted-foreground">
            {formatDateTime(lead.createdAt)}
            {lead.handledByName ? ` · atendida por ${lead.handledByName}` : ''}
          </p>
          <p className="flex flex-wrap gap-x-3">
            {lead.email && (
              <a className="underline-offset-2 hover:underline" href={`mailto:${lead.email}`}>
                {lead.email}
              </a>
            )}
            {lead.phone && (
              <a className="underline-offset-2 hover:underline" href={`tel:${lead.phone.replace(/[^\d+]/g, '')}`}>
                {lead.phone}
              </a>
            )}
          </p>
        </div>
        <Badge tone={TONE[lead.status]}>{LEAD_STATUS_LABELS[lead.status]}</Badge>
      </div>
      {lead.message && <p className="whitespace-pre-line rounded-md bg-muted px-3 py-2">{lead.message}</p>}
      {setStatus.error && <Alert>{setStatus.error.message}</Alert>}
      {open && !converting && (
        <div className="flex flex-wrap gap-2">
          {lead.status !== 'contacted' && (
            <Button size="sm" variant="outline" disabled={setStatus.isPending} onClick={() => setStatus.mutate({ id: lead.id, body: { status: 'contacted' } })}>
              Marcar contactada
            </Button>
          )}
          {can('clients.write') && (
            <Button size="sm" onClick={() => setConverting(true)}>
              Convertir en cliente
            </Button>
          )}
          {lead.status !== 'discarded' ? (
            <Button size="sm" variant="ghost" disabled={setStatus.isPending} onClick={() => setStatus.mutate({ id: lead.id, body: { status: 'discarded' } })}>
              Descartar
            </Button>
          ) : (
            <Button size="sm" variant="ghost" disabled={setStatus.isPending} onClick={() => setStatus.mutate({ id: lead.id, body: { status: 'new' } })}>
              Volver a nueva
            </Button>
          )}
        </div>
      )}
      {converting && <ConvertForm lead={lead} onDone={() => setConverting(false)} />}
    </li>
  );
}

const TABS: Array<LeadStatus | 'all'> = [...LEAD_STATUSES, 'all'];

/** Solicitudes de contacto que dejan los visitantes en el sitio público. */
export function LeadsPage() {
  const [status, setStatus] = useState<LeadStatus | 'all'>('new');
  const list = useLeads(status);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Interesados"
        description="Personas que dejaron sus datos en el sitio. Las descartadas se borran a los 90 días y las que nadie convierte, al año."
      />
      <div className="flex gap-1 overflow-x-auto border-b" role="tablist">
        {TABS.map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={status === s}
            onClick={() => setStatus(s)}
            className={cn('whitespace-nowrap border-b-2 px-3 py-2 text-sm', status === s ? 'border-primary font-medium' : 'border-transparent text-muted-foreground hover:text-foreground')}
          >
            {s === 'all' ? 'Todas' : s === 'new' ? 'Nuevas' : s === 'contacted' ? 'Contactadas' : s === 'converted' ? 'Clientes' : 'Descartadas'}
          </button>
        ))}
      </div>
      {list.error && <Alert>{list.error.message}</Alert>}
      <Card>
        <CardContent>
          {list.isPending ? (
            <p className="py-4 text-sm text-muted-foreground">Cargando…</p>
          ) : items.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">No hay solicitudes aquí. Llegan desde el formulario del sitio público (Configuración › Sitio público).</p>
          ) : (
            <ul className="divide-y">
              {items.map((l) => (
                <LeadRow key={l.id} lead={l} />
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
