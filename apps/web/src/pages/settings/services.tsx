import { formatMoney, type Service, serviceInputSchema } from '@sn/shared';
import { type FormEvent, useState } from 'react';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useSaveService, useServices } from '@/features/appointments/queries';
import { fieldErrorsOf } from '@/lib/api';
import { zodFieldErrors } from '@/lib/zod-errors';
import { CalendarClock, Plus } from 'lucide-react';
import { EmptyState } from '@/components/empty-state';
import { celebrate } from '@/components/form/celebrate';
import { ChoiceChips, NumberStepper, SwitchField } from '@/components/form/choices';
import { FormSheet } from '@/components/form/form-sheet';
import { filledShare } from '@/components/form/progress';
import { Loading } from '@/components/loading';

function ServiceForm({ service, onDone }: { service: Service | null; onDone: () => void }) {
  const save = useSaveService();
  const [name, setName] = useState(service?.name ?? '');
  const [description, setDescription] = useState(service?.description ?? '');
  const [duration, setDuration] = useState(service?.durationMin ? String(service.durationMin) : '');
  const [price, setPrice] = useState(service?.price ?? '');
  const [currency, setCurrency] = useState(service?.currency ?? 'CRC');
  const [isVisible, setVisible] = useState(service?.isVisible ?? true);
  const [order, setOrder] = useState(String(service?.sortOrder ?? 0));
  const [local, setLocal] = useState<Record<string, string>>({});
  const fields = { ...fieldErrorsOf(save.error), ...local };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = serviceInputSchema.safeParse({
      name,
      description,
      durationMin: duration ? Number(duration) : null,
      price: price === '' ? null : Number(String(price).replace(',', '.')),
      currency: price === '' ? null : currency,
      isVisible,
      sortOrder: Number(order) || 0,
    });
    if (!parsed.success) {
      setLocal(zodFieldErrors(parsed.error));
      return;
    }
    setLocal({});
    save.mutate(
      { id: service?.id ?? null, body: parsed.data },
      {
        onSuccess: () => {
          celebrate({ title: service ? 'Servicio guardado' : 'Servicio agregado', description: parsed.data.name });
          onDone();
        },
      },
    );
  };

  return (
    <FormSheet
      onClose={onDone}
      onSubmit={submit}
      icon={CalendarClock}
      eyebrow="Configuración"
      title={service ? 'Editar servicio' : 'Servicio nuevo'}
      description="Cada servicio dice cuánto dura la cita y, si querés, cuánto cuesta."
      progress={filledShare([name, duration, price, description])}
      pending={save.isPending}
      error={save.error && !Object.keys(fieldErrorsOf(save.error)).length ? save.error.message : null}
      submitLabel={service ? 'Guardar' : 'Agregar servicio'}
    >
      <FormField id="svc-name" label="Nombre" error={fields.name}>
        <Input id="svc-name" autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} aria-invalid={!!fields.name} placeholder="Por ejemplo: consulta de seguimiento" />
      </FormField>
      <FormField id="svc-duration" label="Duración" hint={duration ? undefined : 'Si lo dejás en blanco, dura 60 minutos.'} error={fields.durationMin}>
        <NumberStepper id="svc-duration" value={duration} onChange={setDuration} step={5} min={10} max={480} start={60} unit="min" invalid={!!fields.durationMin} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
        <FormField id="svc-price" label="Precio (opcional)" error={fields.price}>
          <Input id="svc-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </FormField>
        <FormField id="svc-currency" label="Moneda" group error={fields.currency}>
          <ChoiceChips
            name="svc-currency"
            options={[{ value: 'CRC', label: '₡ CRC' }, { value: 'USD', label: '$ USD' }, ...(currency && currency !== 'CRC' && currency !== 'USD' ? [{ value: currency, label: currency }] : [])]}
            value={currency}
            onChange={(c) => c && setCurrency(c)}
          />
        </FormField>
      </div>
      <FormField id="svc-description" label="Descripción (opcional)" error={fields.description}>
        <Textarea id="svc-description" rows={2} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
      </FormField>
      <FormField id="svc-order" label="Orden en la lista" error={fields.sortOrder}>
        <NumberStepper id="svc-order" value={order} onChange={setOrder} min={0} max={999} invalid={!!fields.sortOrder} />
      </FormField>
      <SwitchField id="svc-visible" label="Los clientes lo pueden elegir" description="Aparece en el portal al pedir una cita." checked={isVisible} onChange={setVisible} />
    </FormSheet>
  );
}

/** Servicios que ofrece la organización: definen la duración de las citas y lo que el cliente elige en el portal. */
export function ServicesSettingsPage() {
  const list = useServices();
  const [editing, setEditing] = useState<Service | 'new' | null>(null);

  if (list.isPending) return <Loading />;
  if (list.error) return <Alert>{list.error.message}</Alert>;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Cada servicio dice cuánto dura la cita. Los visibles aparecen en el portal cuando el cliente pide una cita; los ocultos solo los usa el equipo.
      </p>
      {editing && <ServiceForm service={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />}
      <Button onClick={() => setEditing('new')}>
        <Plus className="size-4" aria-hidden />
        Agregar servicio
      </Button>
      {list.data.length === 0 ? (
        <EmptyState icon={CalendarClock} title="Todavía no hay servicios" description="Sin servicios, las citas duran 60 minutos." />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Servicios</CardTitle>
            <CardDescription>Ocultá un servicio en vez de borrarlo: las citas que ya lo usan lo siguen mostrando.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {list.data.map((s) =>
                (
                  <li key={s.id} className="flex flex-wrap items-start gap-4 py-4">
                    <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-secondary text-primary">
                      <CalendarClock className="size-6" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="font-display text-lg font-bold">{s.name}</p>
                      <div className="flex flex-wrap gap-2 text-xs font-semibold">
                        <span className="rounded-full bg-muted px-3 py-1">{s.durationMin ?? 60} min</span>
                        {s.price !== null && <span className="rounded-full bg-accent-soft px-3 py-1 text-accent-soft-foreground">{formatMoney(Number(s.price), s.currency ?? 'CRC')}</span>}
                      </div>
                      {s.description && <p className="text-sm text-muted-foreground">{s.description}</p>}
                    </div>
                    {!s.isVisible && <Badge>Oculto</Badge>}
                    <Button size="sm" variant="outline" onClick={() => setEditing(s)}>
                      Editar
                    </Button>
                  </li>
                ),
              )}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
