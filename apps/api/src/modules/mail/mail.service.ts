import { Inject, Injectable, Logger } from '@nestjs/common';
import { createTransport, Transporter } from 'nodemailer';
import { ENV, Env } from '../../config/env';
import { safeErrorSummary } from '../../common/http/db-errors';

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Envío de correo por SMTP (Mailpit en local). En pruebas se guardan en
 * memoria (MAIL_TRANSPORT=memory) para poder leerlos.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger('Correo');
  private readonly transporter: Transporter | null;
  readonly outbox: OutgoingMail[] = [];

  constructor(@Inject(ENV) private readonly env: Env) {
    this.transporter =
      process.env.MAIL_TRANSPORT === 'memory'
        ? null
        : createTransport({
            host: env.SMTP_HOST,
            port: env.SMTP_PORT,
            secure: env.SMTP_PORT === 465,
            auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
          });
  }

  async send(mail: OutgoingMail): Promise<void> {
    if (!this.transporter) {
      this.outbox.push(mail);
      return;
    }
    try {
      await this.transporter.sendMail({ from: this.env.MAIL_FROM, ...mail });
    } catch (err) {
      // No se registra el destinatario ni el contenido: puede traer datos personales.
      this.logger.error(`No se pudo enviar un correo: ${safeErrorSummary(err)}`);
      throw err;
    }
  }
}
