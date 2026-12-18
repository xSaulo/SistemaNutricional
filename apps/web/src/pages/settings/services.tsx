import { formatMoney, type Service, serviceInputSchema } from '@sn/shared';
import { type FormEvent, useState } from 'react';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useSaveService, useServices } from '@/features/appointments/queries';
import { fieldErrorsOf } from '@/lib/api';
import { zodFieldErrors } from '@/lib/zod-errors';
import { CalendarClock } from 'lucide-react';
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
    save.mutate({ id: service?.id ?? null, body: parsed.data }, { onSuccess: onDone });
  };

  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <FormField id="svc-name" label="Nombre" error={fields.name}>
          <Input id="svc-name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} aria-invalid={!!fields.name} />
        </FormField>
        <FormField id="svc-duration" label="Duración (min)" error={fields.durationMin}>
          <Input id="svc-duration" type="number" inputMode="numeric" className="w-32" min={10} max={480} step={5} placeholder="60" value={duration} onChange={(e) => setDuration(e.target.value)} />
        </FormField>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
        <FormField id="svc-price" label="Precio (opcional)" error={fields.price}>
          <Input id="svc-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </FormField>
        <FormField id="svc-currency" label="Moneda" error={fields.currency}>
          <Input id="svc-currency" className="w-24" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
        </FormField>
        <FormField id="svc-order" label="Orden" error={fields.sortOrder}>
          <Input id="svc-order" type="number" className="w-24" min={0} max={999} value={order} onChange={(e) => setOrder(e.target.value)} />
        </FormField>
      </div>
      <FormField id="svc-description" label="Descripción (opcional)" error={fields.description}>
        <Textarea id="svc-description" rows={2} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
      </FormField>
      <div className="flex items-center gap-2">
        <input id="svc-visible" type="checkbox" className="size-4" checked={isVisible} onChange={(e) => setVisible(e.target.checked)} />
        <Label htmlFor="svc-visible">Los clientes lo pueden elegir al pedir una cita</Label>
      </div>
      {save.error && !Object.keys(fieldErrorsOf(save.error)).length && <Alert>{save.error.message}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>
          {service ? 'Guardar' : 'Agregar servicio'}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancelar
        </Button>
      </div>
    </form>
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
      {editing === 'new' ? (
        <Card>
          <CardHeader>
            <CardTitle>Servicio nuevo</CardTitle>
          </CardHeader>
          <CardContent>
            <ServiceForm service={null} onDone={() => setEditing(null)} />
          </CardContent>
        </Card>
      ) : (
        <Button onClick={() => setEditing('new')}>Agregar servicio</Button>
      )}
      {list.data.length === 0 ? (
        <p className="text-muted-foreground">Todavía no hay servicios. Sin servicios, las citas duran 60 minutos.</p>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Servicios</CardTitle>
            <CardDescription>Ocultá un servicio en vez de borrarlo: las citas que ya lo usan lo siguen mostrando.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {list.data.map((s) =>
                editing !== 'new' && editing?.id === s.id ? (
                  <li key={s.id} className="py-4">
                    <ServiceForm service={s} onDone={() => setEditing(null)} />
                  </li>
                ) : (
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
