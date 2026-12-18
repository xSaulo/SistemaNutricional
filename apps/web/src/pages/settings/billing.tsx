import {
  BillingInvoice,
  BillingOverview,
  BillingPlan,
  formatMoney,
  INVOICE_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  REPORTABLE_PAYMENT_METHODS,
  reportPaymentSchema,
} from '@sn/shared';
import { useState } from 'react';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useBilling, useChoosePlan, useReportPayment } from '@/features/billing/queries';

const dateFmt = new Intl.DateTimeFormat('es-CR', { day: 'numeric', month: 'long', year: 'numeric' });
/** Fecha de calendario (AAAA-MM-DD) sin correrla por la zona horaria. */
const day = (iso: string) => dateFmt.format(new Date(`${iso.slice(0, 10)}T12:00:00`));
const instant = (iso: string) => dateFmt.format(new Date(iso));
/** Último día pagado: el período termina justo al empezar el siguiente, así que se muestra el día anterior. */
const lastPaidDay = (periodEnd: string) => dateFmt.format(new Date(new Date(periodEnd).getTime() - 1));

const STATUS_TONE: Record<BillingInvoice['status'], 'neutral' | 'primary' | 'accent' | 'danger'> = {
  open: 'accent',
  paid: 'primary',
  overdue: 'danger',
  void: 'neutral',
};

/** Configuración › Plan y pagos: elegir el plan, ver las facturas y reportar pagos (D129 a D134). */
export function BillingSettingsPage() {
  const billing = useBilling();
  if (billing.error) return <Alert>{billing.error.message}</Alert>;
  if (!billing.data) return <p className="text-sm text-muted-foreground">Cargando…</p>;
  return <BillingContent data={billing.data} />;
}

function BillingContent({ data }: { data: BillingOverview }) {
  const toPay = data.invoices.filter((i) => i.status === 'open' || i.status === 'overdue');
  return (
    <div className="space-y-6">
      <StatusCard data={data} />
      {toPay.map((i) => (
        <PayCard key={i.id} invoice={i} data={data} />
      ))}
      <PlansCard data={data} />
      {data.invoices.length > 0 && <InvoicesCard invoices={data.invoices} />}
    </div>
  );
}

function StatusCard({ data }: { data: BillingOverview }) {
  const sub = data.subscription;
  const nextPlan = sub?.nextPlanCode ? data.plans.find((p) => p.code === sub.nextPlanCode) : null;
  let text: string;
  if (data.restricted === 'trial_expired') {
    text = 'La prueba gratis terminó. Elegí un plan y pagá la primera mensualidad para que el equipo y los clientes vuelvan a entrar. Los datos están intactos.';
  } else if (data.restricted === 'suspended') {
    text = 'El acceso está detenido por falta de pago. Al confirmar el pago, el equipo y los clientes vuelven a entrar. Los datos están intactos.';
  } else if (!sub) {
    text = 'La organización no tiene una suscripción vigente. Escribí a soporte.';
  } else if (sub.status === 'trialing') {
    text = sub.trialEndsAt ? `Estás en la prueba gratis hasta el ${instant(sub.trialEndsAt)}.` : 'Estás en la prueba gratis.';
  } else if (sub.status === 'past_due') {
    text = 'Hay una factura vencida. Pagala para que el acceso no se detenga.';
  } else {
    text = `Plan ${sub.planName}: ${formatMoney(sub.price, sub.currency)} al mes${sub.currentPeriodEnd ? `, pagado hasta el ${lastPaidDay(sub.currentPeriodEnd)}` : ''}.`;
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Tu plan</CardTitle>
        <CardDescription>{text}</CardDescription>
      </CardHeader>
      {nextPlan && (
        <CardContent>
          <p className="text-sm">
            Desde la próxima mensualidad pasás al plan {nextPlan.name} ({formatMoney(nextPlan.price, nextPlan.currency)} al mes).
          </p>
        </CardContent>
      )}
    </Card>
  );
}

function limitsText(p: BillingPlan): string {
  const parts = [
    p.limits.maxProfessionals != null && (p.limits.maxProfessionals === 1 ? '1 profesional' : `hasta ${p.limits.maxProfessionals} profesionales`),
    p.limits.maxActiveClients != null && `${p.limits.maxActiveClients} clientes activos`,
    p.limits.storageMb != null && `${Math.round(p.limits.storageMb / 1024)} GB de archivos`,
    p.limits.aiRequestsMonth != null && `${p.limits.aiRequestsMonth} resúmenes con IA al mes`,
  ].filter(Boolean);
  return parts.join(' · ');
}

function PlansCard({ data }: { data: BillingOverview }) {
  const choose = useChoosePlan();
  const sub = data.subscription;
  const active = sub?.status === 'active';
  const current = active ? sub.planCode : null;
  const scheduled = sub?.nextPlanCode ?? null;
  const pending = data.invoices.some((i) => i.payments.some((p) => p.status === 'reported'));
  return (
    <Card>
      <CardHeader>
        <CardTitle>Planes</CardTitle>
        <CardDescription>
          {active
            ? 'Si cambiás de plan, el cambio empieza con la próxima mensualidad.'
            : 'Elegí un plan para emitir la factura. El precio es mensual e incluye el IVA.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {choose.error && <Alert>{choose.error.message}</Alert>}
        {pending && <Alert tone="info">Hay un pago por confirmar. Cuando lo confirmemos vas a poder cambiar de plan.</Alert>}
        <ul className="grid gap-3 sm:grid-cols-3">
          {data.plans.map((p) => {
            const isCurrent = p.code === current && !scheduled;
            const isScheduled = p.code === scheduled;
            const invoiced = !active && data.invoices.some((i) => (i.status === 'open' || i.status === 'overdue') && i.planName === p.name);
            return (
              <li key={p.code} className="flex flex-col gap-2 rounded-lg border p-4">
                <p className="font-medium">{p.name}</p>
                <p className="text-lg font-semibold">
                  {formatMoney(p.price, p.currency)} <span className="text-sm font-normal text-muted-foreground">al mes</span>
                </p>
                {p.description && <p className="text-sm text-muted-foreground">{p.description}</p>}
                <p className="text-xs text-muted-foreground">{limitsText(p)}</p>
                <div className="mt-auto pt-2">
                  {isCurrent || invoiced ? (
                    <Badge tone="primary">{invoiced ? 'Factura emitida' : 'Tu plan'}</Badge>
                  ) : isScheduled ? (
                    <Badge tone="accent">Desde la próxima mensualidad</Badge>
                  ) : (
                    <Button size="sm" variant="outline" disabled={choose.isPending || pending} onClick={() => choose.mutate(p.code)}>
                      {active ? 'Cambiar a este plan' : 'Elegir este plan'}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {active && scheduled && current && (
          <Button size="sm" variant="ghost" disabled={choose.isPending || pending} onClick={() => choose.mutate(current)}>
            Quedarme en el plan {sub.planName}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function PayCard({ invoice, data }: { invoice: BillingInvoice; data: BillingOverview }) {
  const report = useReportPayment();
  const today = new Date().toLocaleDateString('en-CA');
  const [form, setForm] = useState({ method: 'sinpe' as (typeof REPORTABLE_PAYMENT_METHODS)[number], reference: '', paidOn: today, amount: String(invoice.amount) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const waiting = invoice.payments.find((p) => p.status === 'reported');
  const rejected = [...invoice.payments].reverse().find((p) => p.status === 'rejected');
  const ins = data.instructions;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = reportPaymentSchema.safeParse(form);
    if (!parsed.success) {
      const out: Record<string, string> = {};
      for (const issue of parsed.error.issues) out[String(issue.path[0])] ??= issue.message;
      setErrors(out);
      return;
    }
    setErrors({});
    report.mutate({ invoiceId: invoice.id, body: parsed.data });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          Factura {invoice.number}: {formatMoney(invoice.amount, invoice.currency)}
        </CardTitle>
        <CardDescription>
          Plan {invoice.planName}, del {day(invoice.periodStart)} al {day(invoice.periodEnd)}.{' '}
          {invoice.status === 'overdue' ? `Venció el ${day(invoice.dueDate)}.` : `Vence el ${day(invoice.dueDate)}.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {waiting ? (
          <Alert tone="info">
            Reportaste un pago de {formatMoney(waiting.amount, waiting.currency)} ({PAYMENT_METHOD_LABELS[waiting.method]}, referencia {waiting.reference}). Lo
            estamos revisando y te avisamos al confirmarlo.
          </Alert>
        ) : (
          <>
            {rejected && (
              <Alert>
                No pudimos confirmar el pago con referencia {rejected.reference}: {rejected.rejectionReason}
              </Alert>
            )}
            {ins ? (
              <div className="space-y-1 rounded-lg bg-muted p-3 text-sm">
                <p className="font-medium">Cómo pagar</p>
                {ins.sinpePhone && (
                  <p>
                    SINPE Móvil al {ins.sinpePhone}
                    {ins.sinpeName ? ` (${ins.sinpeName})` : ''}.
                  </p>
                )}
                {ins.bankDetails && <p className="whitespace-pre-line">Transferencia: {ins.bankDetails}</p>}
                <p className="text-muted-foreground">En el detalle escribí {invoice.number}. Después reportá el pago aquí abajo.</p>
              </div>
            ) : (
              <Alert tone="info">Todavía no hay datos para pagar. Escribí a soporte para recibirlos.</Alert>
            )}
            <form className="grid gap-3 sm:grid-cols-2" noValidate onSubmit={submit}>
              {report.error && <Alert className="sm:col-span-2">{report.error.message}</Alert>}
              <FormField id={`method-${invoice.id}`} label="Forma de pago" error={errors.method}>
                <Select
                  id={`method-${invoice.id}`}
                  value={form.method}
                  onChange={(e) => setForm({ ...form, method: e.target.value as typeof form.method })}
                >
                  {REPORTABLE_PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {PAYMENT_METHOD_LABELS[m]}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField id={`reference-${invoice.id}`} label="Número de comprobante o referencia" error={errors.reference}>
                <Input id={`reference-${invoice.id}`} value={form.reference} maxLength={120} onChange={(e) => setForm({ ...form, reference: e.target.value })} />
              </FormField>
              <FormField id={`paidOn-${invoice.id}`} label="Fecha del pago" error={errors.paidOn}>
                <Input id={`paidOn-${invoice.id}`} type="date" value={form.paidOn} max={today} onChange={(e) => setForm({ ...form, paidOn: e.target.value })} />
              </FormField>
              <FormField id={`amount-${invoice.id}`} label={`Monto (${invoice.currency})`} error={errors.amount}>
                <Input
                  id={`amount-${invoice.id}`}
                  inputMode="decimal"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                />
              </FormField>
              <div className="sm:col-span-2">
                <Button type="submit" disabled={report.isPending}>
                  {report.isPending ? 'Enviando…' : 'Reportar el pago'}
                </Button>
              </div>
            </form>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function InvoicesCard({ invoices }: { invoices: BillingInvoice[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Facturas</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {invoices.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-sm">
              <span className="font-medium">{i.number}</span>
              <span className="text-muted-foreground">
                {i.planName}, {day(i.periodStart)} al {day(i.periodEnd)}
              </span>
              <span className="ml-auto">{formatMoney(i.amount, i.currency)}</span>
              <Badge tone={STATUS_TONE[i.status]}>{INVOICE_STATUS_LABELS[i.status]}</Badge>
              {i.payments.length > 0 && (
                <span className="w-full text-xs text-muted-foreground">
                  {i.payments
                    .map((p) => `${PAYMENT_METHOD_LABELS[p.method]} ${formatMoney(p.amount, p.currency)} (${PAYMENT_STATUS_LABELS[p.status].toLowerCase()})`)
                    .join(' · ')}
                </span>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
