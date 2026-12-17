import { z } from 'zod';

/**
 * Avisos (bandeja, push y correo), preferencias de cada persona y
 * recordatorios de los clientes.
 */

// -----------------------------------------------------------------------------
// Avisos y preferencias
// -----------------------------------------------------------------------------

export const NOTIFICATION_CATEGORIES = ['reminders', 'questionnaires', 'plans', 'appointments', 'messages', 'system'] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_CHANNELS = ['push', 'email', 'in_app'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, string> = {
  reminders: 'Recordatorios',
  questionnaires: 'Cuestionario semanal',
  plans: 'Planes y rutinas nuevos',
  appointments: 'Citas',
  messages: 'Mensajes',
  system: 'Avisos de la cuenta',
};

export const NOTIFICATION_CATEGORY_HINTS: Record<NotificationCategory, string> = {
  reminders: 'Comidas, suplementos, agua y entrenamiento a su hora.',
  questionnaires: 'Cuando hay un cuestionario por contestar o una respuesta por revisar.',
  plans: 'Cuando hay un plan alimenticio o una rutina nueva.',
  appointments: 'Solicitudes, confirmaciones, cambios y el recordatorio un día antes.',
  messages: 'Mensajes del chat (llega más adelante).',
  system: 'Cambios en tu cuenta y en la organización.',
};

/**
 * Lo que recibe cada quien si no ha cambiado nada (D80): push para todo y
 * correo solo para lo que no se repite a diario, para no llenar el buzón.
 */
export const DEFAULT_NOTIFICATION_PREFERENCES: Record<NotificationCategory, { push: boolean; email: boolean }> = {
  reminders: { push: true, email: false },
  questionnaires: { push: true, email: true },
  plans: { push: true, email: true },
  appointments: { push: true, email: true },
  messages: { push: true, email: false },
  system: { push: true, email: true },
};

export interface NotificationPreference {
  category: NotificationCategory;
  push: boolean;
  email: boolean;
}

export const notificationPreferencesSchema = z.object({
  preferences: z
    .array(
      z.object({
        category: z.enum(NOTIFICATION_CATEGORIES),
        push: z.boolean(),
        email: z.boolean(),
      }),
    )
    .min(1)
    .max(NOTIFICATION_CATEGORIES.length),
});
export type NotificationPreferencesInput = z.infer<typeof notificationPreferencesSchema>;

export interface AppNotification {
  id: string;
  category: NotificationCategory;
  title: string;
  body: string | null;
  /** Dirección dentro de la app que abre el aviso. */
  url: string | null;
  createdAt: string;
  readAt: string | null;
}

export const notificationsQuerySchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  unread: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});
export type NotificationsQuery = z.infer<typeof notificationsQuerySchema>;

export interface PushConfig {
  /** El servidor tiene llaves VAPID y puede mandar push. */
  enabled: boolean;
  publicKey: string | null;
}

/** Suscripción que entrega el navegador (PushSubscription.toJSON()). */
export const pushSubscriptionSchema = z.object({
  endpoint: z
    .string()
    .max(1000)
    .refine((v) => /^https:\/\/[^\s/]+\//.test(v), { error: 'La dirección del servicio de push no es válida.' }),
  keys: z.object({
    p256dh: z.string().min(1).max(200),
    auth: z.string().min(1).max(100),
  }),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

export const pushUnsubscribeSchema = z.object({ endpoint: z.string().max(1000) });

// -----------------------------------------------------------------------------
// Recordatorios
// -----------------------------------------------------------------------------

export const REMINDER_ITEM_TYPES = ['meal', 'supplement', 'workout', 'water', 'questionnaire', 'custom'] as const;
export type ReminderItemType = (typeof REMINDER_ITEM_TYPES)[number];

export const REMINDER_ITEM_LABELS: Record<ReminderItemType, string> = {
  meal: 'Comida',
  supplement: 'Suplemento',
  workout: 'Entrenamiento',
  water: 'Agua',
  questionnaire: 'Cuestionario',
  custom: 'Otro',
};

/** Tipos que se pueden crear a mano; los demás salen del plan y de la rutina. */
export const MANUAL_REMINDER_TYPES = ['water', 'custom'] as const;

const hhmm = () =>
  z
    .string({ error: 'Escribí la hora como 07:30.' })
    .trim()
    .refine((v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v), { error: 'Escribí la hora como 07:30.' });

const daysMask = () =>
  z.number({ error: 'Elegí al menos un día.' }).int().min(1, { error: 'Elegí al menos un día.' }).max(127, { error: 'Elegí al menos un día.' });

const grace = () =>
  z.number({ error: 'Escribí los minutos.' }).int().min(0, { error: 'No puede ser negativo.' }).max(240, { error: 'Máximo 4 horas.' });

const title = () =>
  z.string({ error: 'Escribí de qué es el recordatorio.' }).trim().min(1, { error: 'Escribí de qué es el recordatorio.' }).max(80, { error: 'Es demasiado largo.' });

export const reminderCreateSchema = z.object({
  itemType: z.enum(MANUAL_REMINDER_TYPES),
  title: title(),
  timeOfDay: hhmm(),
  daysOfWeek: daysMask().default(127),
  graceMinutes: grace().default(0),
  isActive: z.boolean().default(true),
});
export type ReminderCreate = z.infer<typeof reminderCreateSchema>;

export const reminderUpdateSchema = z
  .object({
    title: title(),
    timeOfDay: hhmm(),
    daysOfWeek: daysMask(),
    graceMinutes: grace(),
    isActive: z.boolean(),
  })
  .partial();
export type ReminderUpdate = z.infer<typeof reminderUpdateSchema>;

export interface ReminderRule {
  id: string;
  itemType: ReminderItemType;
  refId: string | null;
  title: string;
  timeOfDay: string;
  daysOfWeek: number;
  graceMinutes: number;
  /** plan: sale del plan o la rutina vigente; manual: lo creó alguien. */
  source: 'plan' | 'manual';
  isActive: boolean;
  nextFireAt: string | null;
}

export interface ReminderList {
  /** La persona tiene acceso al portal (sin acceso no recibe avisos). */
  hasPortalAccess: boolean;
  rules: ReminderRule[];
}

/** Nombre corto de los días de una máscara (lunes = bit 1). */
export const WEEKDAY_SHORT_LABELS = ['L', 'K', 'M', 'J', 'V', 'S', 'D'] as const;
