import type { Env } from '../../../config/env';

/**
 * Cómo se cobra la mensualidad (D133). Hoy solo existe el cobro a mano: el
 * dueño paga por SINPE Móvil o transferencia, reporta el pago y el proveedor lo
 * confirma. Una pasarela de tarjeta se agrega como otra implementación: abre
 * el pago (`checkout`) y, cuando la pasarela avisa que entró el dinero, llama
 * a BillingService.confirmPayment con su referencia.
 */
export interface PaymentGateway {
  readonly name: string;
  /** ¿Puede abrir un pago con tarjeta desde la pantalla? */
  readonly checkout: boolean;
}

export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');

export class ManualGateway implements PaymentGateway {
  readonly name = 'manual';
  readonly checkout = false;
}

export function gatewayFrom(env: Env): PaymentGateway {
  switch (env.BILLING_GATEWAY) {
    case 'manual':
      return new ManualGateway();
  }
}
