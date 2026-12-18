/**
 * Catálogo de permisos. La base guarda los permisos de cada rol en
 * role_permissions (texto); este catálogo es la fuente de verdad de cuáles
 * existen. Agregar un permiso = agregarlo aquí y en los roles base que lo usen.
 */
export const PERMISSIONS = {
  'organization.manage': 'Configurar la organización, la marca y los campos del expediente',
  'members.read': 'Ver el equipo de la organización',
  'members.manage': 'Invitar, desactivar y cambiar el rol de miembros',
  'roles.manage': 'Crear y editar roles',
  'clients.read': 'Ver clientes asignados',
  'clients.all': 'Ver todos los clientes de la organización, no solo los asignados',
  'clients.write': 'Crear y editar datos personales de clientes',
  'clients.archive': 'Archivar clientes',
  'records.read': 'Ver el expediente clínico (condiciones, medicamentos, consultas)',
  'records.write': 'Editar el expediente clínico',
  'consents.manage': 'Registrar consentimientos del cliente',
  'files.upload': 'Subir documentos al expediente',
  'measurements.read': 'Ver mediciones',
  'measurements.write': 'Registrar mediciones',
  'nutrition.foods.manage': 'Agregar y editar alimentos propios',
  'nutrition.plans.read': 'Ver planes alimenticios',
  'nutrition.plans.write': 'Crear y publicar planes alimenticios',
  'training.exercises.manage': 'Agregar y editar ejercicios propios',
  'training.routines.read': 'Ver rutinas de entrenamiento',
  'training.routines.write': 'Crear y publicar rutinas de entrenamiento',
  'adherence.read': 'Ver el cumplimiento diario de los clientes',
  'questionnaires.read': 'Ver las respuestas del cuestionario semanal',
  'questionnaires.manage': 'Configurar el cuestionario semanal y revisar las respuestas',
  'reminders.manage': 'Ver y ajustar los recordatorios de los clientes',
  'appointments.manage': 'Llevar su agenda: horario de atención y citas de sus clientes',
  'appointments.all': 'Ver y manejar la agenda de todo el equipo',
  'learning.manage': 'Escribir y publicar guías para los clientes (pesar alimentos, porciones)',
  'privacy.manage': 'Atender las solicitudes de los clientes sobre sus datos y exportar sus datos',
  'messages.manage': 'Leer y contestar los mensajes de los clientes que atiende',
  'photos.read': 'Ver las fotos de progreso (con el consentimiento del cliente)',
  'photos.manage': 'Subir y retirar fotos de progreso',
  'leads.manage': 'Atender las solicitudes de contacto que llegan desde el sitio público',
  'ai.use': 'Pedir borradores de apoyo a la IA (con el consentimiento del cliente)',
  'billing.manage': 'Elegir el plan, ver las facturas y reportar pagos de la mensualidad',
  'audit.read': 'Ver la bitácora de accesos y cambios',
} as const;

export type Permission = keyof typeof PERMISSIONS;

export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export function isPermission(value: string): value is Permission {
  return Object.prototype.hasOwnProperty.call(PERMISSIONS, value);
}

export interface BaseRole {
  key: string;
  name: string;
  description: string;
  permissions: readonly Permission[];
}

/** Roles que se copian a cada organización nueva. El dueño puede crear otros. */
export const BASE_ROLES: readonly BaseRole[] = [
  {
    key: 'owner',
    name: 'Dueño',
    description: 'Acceso total a la organización.',
    permissions: ALL_PERMISSIONS,
  },
  {
    key: 'nutritionist',
    name: 'Nutricionista',
    description: 'Atiende a sus clientes: expediente, mediciones y planes alimenticios.',
    permissions: [
      'members.read',
      'clients.read',
      'clients.write',
      'clients.archive',
      'records.read',
      'records.write',
      'consents.manage',
      'files.upload',
      'measurements.read',
      'measurements.write',
      'nutrition.foods.manage',
      'nutrition.plans.read',
      'nutrition.plans.write',
      'training.routines.read',
      'adherence.read',
      'questionnaires.read',
      'questionnaires.manage',
      'reminders.manage',
      'appointments.manage',
      'learning.manage',
      'privacy.manage',
      'messages.manage',
      'photos.read',
      'photos.manage',
      'leads.manage',
      'ai.use',
    ],
  },
  {
    key: 'trainer',
    name: 'Entrenador',
    description: 'Atiende a sus clientes: mediciones y entrenamiento; ve el expediente sin editarlo.',
    permissions: [
      'members.read',
      'clients.read',
      'records.read',
      'measurements.read',
      'measurements.write',
      'nutrition.plans.read',
      'training.exercises.manage',
      'training.routines.read',
      'training.routines.write',
      'adherence.read',
      'questionnaires.read',
      'questionnaires.manage',
      'reminders.manage',
      'appointments.manage',
      'learning.manage',
      'messages.manage',
      'photos.read',
      'photos.manage',
      'ai.use',
    ],
  },
  {
    key: 'assistant',
    name: 'Asistente',
    description: 'Personal autorizado: registra clientes y consentimientos; no ve datos clínicos.',
    permissions: [
      'members.read',
      'clients.read',
      'clients.all',
      'clients.write',
      'consents.manage',
      'files.upload',
      'appointments.manage',
      'appointments.all',
      'leads.manage',
    ],
  },
];
