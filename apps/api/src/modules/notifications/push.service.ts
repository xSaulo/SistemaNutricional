import { Inject, Injectable, Logger } from '@nestjs/common';
import webpush from 'web-push';
import { ENV, Env } from '../../config/env';
import { safeErrorSummary } from '../../common/http/db-errors';

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  authSecret: string;
}

export interface PushPayload {
  title: string;
  body: string | null;
  /** Dirección completa que abre el aviso. */
  url: string | null;
  /** Avisos con la misma etiqueta se reemplazan en el teléfono. */
  tag: string;
}

/** ok: llegó al servicio de push; gone: el dispositivo ya no existe; error: falló por otra cosa. */
export type PushResult = 'ok' | 'gone' | 'error';

/**
 * Push web con VAPID. En pruebas (PUSH_TRANSPORT=memory) guarda los envíos en
 * memoria: una dirección que contiene /gone/ responde como dispositivo
 * borrado y una con /fail/ como error del servicio.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger('Push');
  private readonly memory = process.env.PUSH_TRANSPORT === 'memory';
  readonly outbox: { endpoint: string; payload: PushPayload }[] = [];
  readonly publicKey: string | null;

  constructor(@Inject(ENV) private readonly env: Env) {
    if (this.memory) {
      this.publicKey = env.VAPID_PUBLIC_KEY ?? 'llave-publica-de-pruebas';
    } else if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
      this.publicKey = env.VAPID_PUBLIC_KEY;
    } else {
      this.publicKey = null;
    }
  }

  get enabled(): boolean {
    return this.publicKey !== null;
  }

  async send(target: PushTarget, payload: PushPayload): Promise<PushResult> {
    if (!this.enabled) return 'error';
    if (this.memory) {
      if (target.endpoint.includes('/gone/')) return 'gone';
      if (target.endpoint.includes('/fail/')) return 'error';
      this.outbox.push({ endpoint: target.endpoint, payload });
      return 'ok';
    }
    try {
      await webpush.sendNotification(
        { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.authSecret } },
        JSON.stringify(payload),
        {
          TTL: 6 * 3600,
          urgency: 'normal',
          timeout: 10_000,
          vapidDetails: { subject: this.env.VAPID_SUBJECT, publicKey: this.env.VAPID_PUBLIC_KEY!, privateKey: this.env.VAPID_PRIVATE_KEY! },
        },
      );
      return 'ok';
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) return 'gone';
      // No se registra el dispositivo ni el contenido del aviso.
      this.logger.warn(`El servicio de push respondió con error ${status ?? safeErrorSummary(err)}`);
      return 'error';
    }
  }
}
