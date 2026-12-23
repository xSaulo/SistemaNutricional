import { type Lead, LEAD_STATUS_LABELS, LEAD_STATUSES, leadConvertSchema, type LeadStatus, splitFullName } from '@sn/shared';
import { type FormEvent, useState } from 'react';
import { Inbox, Mail, Phone } from 'lucide-react';
import { Link } from 'react-router';
import { celebrate } from '@/components/form/celebrate';
import { DataPanel, PanelFooter, PanelToolbar } from '@/components/data-panel';
import { EmptyState } from '@/components/empty-state';
import { FilterPills } from '@/components/filter-pills';
import { FormField } from '@/components/form-field';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Initials } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import { useCan } from '@/features/auth/permissions';
import { useConvertLead, useLeads, useSetLeadStatus } from '@/features/site/queries';
import { fieldErrorsOf } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { Loading } from '@/components/loading';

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
    convert.mutate(
      { id: lead.id, body: parsed.data },
      {
        onSuccess: () => {
          celebrate({ title: `¡${parsed.data.firstName} ya es cliente!`, description: 'Quedó como prospecto, listo para su primera consulta.', big: true });
          onDone();
        },
      },
    );
  }

  return (
    <form className="space-y-3 rounded-lg border bg-muted/40 p-4 text-sm" onSubmit={submit} noValidate>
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
    <li className="space-y-3 p-4 text-sm sm:p-5">
      <div className="flex items-start gap-3">
        <Initials name={lead.fullName} className={lead.status === 'new' ? 'bg-primary text-primary-foreground' : undefined} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-base font-semibold">
              {lead.convertedClientId ? (
                <Link className="underline-offset-2 hover:underline" to={`/app/clientes/${lead.convertedClientId}`}>
                  {lead.fullName}
                </Link>
              ) : (
                lead.fullName
              )}
            </p>
            <Badge tone={TONE[lead.status]}>{LEAD_STATUS_LABELS[lead.status]}</Badge>
          </div>
          <p className="text-muted-foreground">
            {lead.serviceName ? `${lead.serviceName} · ` : ''}
            {formatDateTime(lead.createdAt)}
            {lead.handledByName ? ` · atendida por ${lead.handledByName}` : ''}
          </p>
        </div>
      </div>
      {(lead.email || lead.phone) && (
        <div className="flex flex-wrap gap-2">
          {lead.email && (
            <a className="inline-flex min-h-9 items-center gap-2 rounded-full bg-secondary px-3 font-medium text-secondary-foreground hover:bg-secondary/70" href={`mailto:${lead.email}`}>
              <Mail className="size-4" aria-hidden />
              {lead.email}
            </a>
          )}
          {lead.phone && (
            <a
              className="inline-flex min-h-9 items-center gap-2 rounded-full bg-secondary px-3 font-medium text-secondary-foreground hover:bg-secondary/70"
              href={`tel:${lead.phone.replace(/[^\d+]/g, '')}`}
            >
              <Phone className="size-4" aria-hidden />
              {lead.phone}
            </a>
          )}
        </div>
      )}
      {lead.message && <p className="whitespace-pre-line rounded-lg bg-muted px-4 py-3">{lead.message}</p>}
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

const TAB_LABELS: Record<LeadStatus | 'all', string> = { new: 'Nuevas', contacted: 'Contactadas', converted: 'Clientes', discarded: 'Descartadas', all: 'Todas' };
const TABS = [...LEAD_STATUSES, 'all' as const].map((s) => [s, TAB_LABELS[s]] as const);

/** Solicitudes de contacto que dejan los visitantes en el sitio público. */
export function LeadsPage() {
  const [status, setStatus] = useState<LeadStatus | 'all'>('new');
  const list = useLeads(status);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Interesados"
        description="Personas que dejaron sus datos en el sitio. Las descartadas se borran a los 90 días y las que nadie convierte, al año."
      />
      <DataPanel label="Solicitudes">
        <PanelToolbar>
          <FilterPills options={TABS} value={status} onChange={setStatus} label="Qué solicitudes ver" />
        </PanelToolbar>
        {list.error && <Alert className="m-4">{list.error.message}</Alert>}
        {list.isPending ? (
          <Loading className="p-5" />
        ) : items.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title="Nada por aquí"
            description="Las solicitudes llegan desde el formulario de tu sitio público. Lo configurás en Configuración › Sitio público."
            className="rounded-none border-0"
          />
        ) : (
          <ul className="divide-y">
            {items.map((l) => (
              <LeadRow key={l.id} lead={l} />
            ))}
          </ul>
        )}
        {list.hasNextPage && (
          <PanelFooter className="justify-center">
            <Button variant="outline" size="sm" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
              Ver más
            </Button>
          </PanelFooter>
        )}
      </DataPanel>
    </div>
  );
}
