import { z } from 'zod';

const boolFromString = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DEPLOYMENT_MODE: z.enum(['saas', 'standalone']).default('saas'),
  DATABASE_URL: z.string().url(),
  DATABASE_OWNER_URL: z.string().url().optional(),
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET debe tener al menos 32 caracteres'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(15 * 60),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  WEB_URL_TEMPLATE: z.string().default('http://{slug}.localhost:5173'),
  COOKIE_SECURE: boolFromString.optional(),
  TRUST_PROXY: boolFromString.default(false),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  MAIL_FROM: z.string().default('Sistema Nutricional <no-responder@sistemanutricional.local>'),
  STANDALONE_ORG_SLUG: z.string().optional(),
  LOGIN_MAX_FAILED_ATTEMPTS: z.coerce.number().int().positive().default(5),
  LOGIN_LOCK_MINUTES: z.coerce.number().int().positive().default(15),
  // Dirección del sitio de la plataforma (registro de organizaciones nuevas).
  PLATFORM_WEB_URL: z.string().default('http://localhost:5173'),
  // Almacenamiento de archivos: local (carpeta en disco) o memory (pruebas). S3 llega con los documentos.
  STORAGE_DRIVER: z.enum(['local', 'memory']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('./storage'),
  STORAGE_BUCKET: z.string().default('sn-files'),
  // Llave para cifrar datos personales (cédula): 32 bytes en base64. Obligatoria en producción.
  DATA_ENCRYPTION_KEY: z.string().optional(),
  // Push web (VAPID). Sin llaves no se manda push y los avisos van por correo.
  // Se generan con: pnpm --filter @sn/api push:keys
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default('mailto:soporte@sistemanutricional.local'),
  // Conexiones de la cola de trabajos (pg-boss) en el trabajador.
  JOBS_POOL_MAX: z.coerce.number().int().positive().default(3),
  // IA de apoyo. off = apagada (por defecto); anthropic = la API de Claude (lee
  // ANTHROPIC_API_KEY); memory = respuestas fijas para pruebas.
  AI_PROVIDER: z.enum(['off', 'anthropic', 'memory']).default('off'),
  AI_MODEL: z.string().default('claude-opus-5-5'),
  AI_EFFORT: z.enum(['low', 'medium', 'high']).default('medium'),
  // Pedidos por organización y mes cuando el plan no fija ai_requests_month.
  AI_MONTHLY_LIMIT: z.coerce.number().int().min(0).default(50),
  // Precio por millón de tokens para estimar el costo de cada pedido (USD).
  AI_PRICE_INPUT_PER_MTOK: z.coerce.number().min(0).default(4),
  AI_PRICE_OUTPUT_PER_MTOK: z.coerce.number().min(0).default(20),
  // Cobro de mensualidades (D129 a D134). manual = el dueño paga por SINPE Móvil
  // o transferencia y reporta el pago; el proveedor lo confirma. La pasarela
  // de tarjeta se agrega aquí cuando se elija una.
  BILLING_GATEWAY: z.enum(['manual']).default('manual'),
  // Días después del vencimiento antes de suspender por falta de pago.
  BILLING_GRACE_DAYS: z.coerce.number().int().min(0).max(60).default(10),
  // Datos que ve el dueño para pagar. Vacíos = la pantalla pide escribir a soporte.
  BILLING_SINPE_PHONE: z.string().optional(),
  BILLING_SINPE_NAME: z.string().optional(),
  BILLING_BANK_DETAILS: z.string().optional(),
  // Correo del proveedor que recibe el aviso de cada pago reportado.
  BILLING_NOTIFY_EMAIL: z.string().email().optional(),
});

export type Env = z.infer<typeof envSchema> & { COOKIE_SECURE: boolean };

/** Lee y valida las variables de entorno. Falla al arrancar si falta algo. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuración inválida: ${detail}`);
  }
  const env = parsed.data;
  return { ...env, COOKIE_SECURE: env.COOKIE_SECURE ?? env.NODE_ENV === 'production' };
}

export const ENV = Symbol('ENV');
