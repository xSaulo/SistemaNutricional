import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { formatMoney, PAYMENT_METHOD_LABELS } from '@sn/shared';
import { AppModule } from '../../app.module';
import { BillingService } from '../../modules/platform/billing/billing.service';
import { loadEnvFile } from './load-env-file';

/**
 * Herramienta del proveedor para el cobro a mano (D133), mientras no haya
 * pasarela ni panel de la plataforma:
 *
 *   pnpm --filter @sn/api billing pagos                      pagos reportados por revisar
 *   pnpm --filter @sn/api billing confirmar <id>             confirma un pago
 *   pnpm --filter @sn/api billing rechazar <id> "motivo"     lo rechaza y avisa al dueño
 *   pnpm --filter @sn/api billing extender-prueba <slug> <días>
 */
async function main() {
  loadEnvFile();
  const [command, ...args] = process.argv.slice(2);
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  const billing = app.get(BillingService);
  try {
    switch (command) {
      case 'pagos': {
        const list = await billing.reportedPayments();
        if (!list.length) console.log('No hay pagos por revisar.');
        for (const p of list) {
          console.log(
            [
              p.id,
              `${p.organizationName} (${p.organizationSlug})`,
              `factura ${p.invoiceNumber} de ${formatMoney(p.invoiceAmount, p.currency)}`,
              `pagó ${formatMoney(p.amount, p.currency)} por ${PAYMENT_METHOD_LABELS[p.method]} el ${p.paidOn}`,
              `referencia ${p.reference}`,
            ].join(' · '),
          );
        }
        break;
      }
      case 'confirmar': {
        if (!args[0]) throw new Error('Falta el id del pago.');
        const r = await billing.confirmPayment(args[0]);
        console.log(r.invoicePaid ? 'Pago confirmado: la factura quedó pagada.' : 'Pago confirmado: la factura todavía no está cubierta.');
        break;
      }
      case 'rechazar': {
        if (!args[0] || !args[1]) throw new Error('Uso: rechazar <id> "motivo".');
        await billing.rejectPayment(args[0], args.slice(1).join(' '));
        console.log('Pago rechazado; se avisó al dueño.');
        break;
      }
      case 'extender-prueba': {
        const days = Number(args[1]);
        if (!args[0] || !Number.isInteger(days)) throw new Error('Uso: extender-prueba <slug> <días>.');
        const r = await billing.extendTrial(args[0], days);
        console.log(`La prueba termina ahora el ${r.trialEndsAt}.`);
        break;
      }
      default:
        console.log('Comandos: pagos | confirmar <id> | rechazar <id> "motivo" | extender-prueba <slug> <días>');
    }
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  const body = (err as { response?: { error?: { message?: string } } }).response?.error?.message;
  console.error(body ?? (err instanceof Error ? err.message : err));
  process.exit(1);
});
