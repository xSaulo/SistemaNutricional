import { z } from 'zod';

/**
 * Cobro de mensualidades (D129 a D134). Valores que comparten la API y la
 * pantalla «Plan y pagos».
 */
export const BILLING_RULES = {
  /** Días sin pagar después del vencimiento antes de suspender (si la configuración no dice otra cosa). */
  graceDays: 10,
  /** Días antes de terminar el período en que se emite la factura siguiente. */
  renewalNoticeDays: 7,
  /** Días antes de que termine la prueba en que se avisa al dueño. */
  trialNoticeDays: 3,
  /** Facturas que muestra la pantalla. */
  invoicesShown: 12,
  referenceMax: 120,
  rejectionMax: 300,
} as const;

export const PAYMENT_METHODS = ['sinpe', 'bank_transfer', 'card', 'cash', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
/** Lo que el dueño puede reportar a mano; la tarjeta llega con la pasarela. */
export const REPORTABLE_PAYMENT_METHODS = ['sinpe', 'bank_transfer', 'other'] as const;

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  sinpe: 'SINPE Móvil',
  bank_transfer: 'Transferencia',
  card: 'Tarjeta',
  cash: 'Efectivo',
  other: 'Otro',
};

export type InvoiceStatus = 'open' | 'paid' | 'overdue' | 'void';
export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  open: 'Por pagar',
  paid: 'Pagada',
  overdue: 'Vencida',
  void: 'Anulada',
};

export type PaymentStatus = 'reported' | 'confirmed' | 'rejected';
export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  reported: 'Por confirmar',
  confirmed: 'Confirmado',
  rejected: 'Rechazado',
};

export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'suspended' | 'cancelled' | 'expired';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'Usá una fecha válida.' });

export const choosePlanSchema = z.object({
  planCode: z.string().trim().min(1).max(40),
});
export type ChoosePlanInput = z.infer<typeof choosePlanSchema>;

export const reportPaymentSchema = z.object({
  method: z.enum(REPORTABLE_PAYMENT_METHODS),
  reference: z
    .string()
    .trim()
    .min(3, { error: 'Escribí el número de comprobante o la referencia.' })
    .max(BILLING_RULES.referenceMax),
  paidOn: isoDate,
  amount: z.coerce
    .number({ error: 'Escribí el monto.' })
    .positive({ error: 'El monto tiene que ser mayor que cero.' })
    .max(100_000_000)
    .refine((n) => Math.round(n * 100) === n * 100, { error: 'Usá como máximo dos decimales.' }),
});
export type ReportPaymentInput = z.infer<typeof reportPaymentSchema>;

export interface BillingPlan {
  code: string;
  name: string;
  description: string | null;
  price: number;
  currency: string;
  limits: { maxProfessionals: number | null; maxActiveClients: number | null; storageMb: number | null; aiRequestsMonth: number | null };
}

export interface BillingPayment {
  id: string;
  method: PaymentMethod;
  reference: string;
  paidOn: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  rejectionReason: string | null;
  createdAt: string;
}

export interface BillingInvoice {
  id: string;
  number: string;
  planName: string;
  periodStart: string;
  periodEnd: string;
  amount: number;
  currency: string;
  status: InvoiceStatus;
  dueDate: string;
  paidAt: string | null;
  payments: BillingPayment[];
}

export interface BillingOverview {
  /** Cómo se paga: a mano (SINPE o transferencia, con confirmación) o con pasarela (D133). */
  gateway: { name: string; checkout: boolean };
  organizationStatus: string;
  /** Si la organización solo puede entrar a esta pantalla, por qué. */
  restricted: 'trial_expired' | 'suspended' | null;
  subscription: {
    status: SubscriptionStatus;
    planCode: string;
    planName: string;
    price: number;
    currency: string;
    trialEndsAt: string | null;
    currentPeriodEnd: string | null;
    nextPlanCode: string | null;
  } | null;
  plans: BillingPlan[];
  invoices: BillingInvoice[];
  /** Datos para pagar a mano; null si la plataforma no los configuró. */
  instructions: { sinpePhone: string | null; sinpeName: string | null; bankDetails: string | null } | null;
}

/** Monto con su moneda, como se muestra en Costa Rica (₡14 900). */
export function formatMoney(amount: number, currency: string): string {
  try {
    // Sin céntimos cuando el monto es entero: «₡14 900» y no «₡14 900,00».
    const decimals = Number.isInteger(amount) ? 0 : 2;
    return new Intl.NumberFormat('es-CR', { style: 'currency', currency: currency.toUpperCase(), minimumFractionDigits: decimals, maximumFractionDigits: 2 }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency.toUpperCase()}`;
  }
}
