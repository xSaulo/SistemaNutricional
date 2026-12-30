# CLAUDE.md

Guía para cualquier sesión de Claude (Claude Duet o Claude Code) que trabaje en este repositorio. Léela completa antes de tocar código.

## Qué es

Plataforma web para nutricionistas, entrenadores personales y sus clientes: expediente integral, mediciones con cálculos, planes alimenticios, checklist diario de cumplimiento, rutinas de entrenamiento, cuestionario semanal, recordatorios, reportes, chat e IA de apoyo. Se vende de dos formas con el mismo código:

- **Opción A · Alquiler mensual:** el proveedor paga el hosting; muchas organizaciones en una sola base, separadas por `organization_id` y Row Level Security. Sin prueba gratis ni elección de planes: el proveedor consigue cada clínica y se la monta; los planes y el cobro van fuera del sistema (D139).
- **Opción B · Compra de contado:** instalación independiente con base propia del comprador (`DEPLOYMENT_MODE=standalone`).

Requerimientos: `Requerimientos_Plataforma_Nutricion_Entrenamiento.pdf`, en los archivos del proyecto de Claude Duet (no está en el repo). Arquitectura: [docs/arquitectura.md](docs/arquitectura.md). Base de datos: [docs/base-de-datos.md](docs/base-de-datos.md) y [db/schema.sql](db/schema.sql).

## Estado actual

Fase 1 completa, en seis entregas (un PR cada una):

1. Base del proyecto, migración de fase 1 e inicio de sesión. **Unida a `main`.**
2. Organizaciones, equipo e invitaciones, marca y clientes. **Unida a `main`.** La prueba de 15 días se retiró con D139 y el registro público con D142.
3. Expediente (hábitos, condiciones, medicamentos, consultas, documentos, consentimientos y cédula cifrada). **Unida a `main`.**
4. Mediciones con cálculos (IMC, gasto energético, % de grasa por pliegues, índices) y gráfico de evolución. **Unida a `main`.**
5. Planes alimenticios (alimentos e intercambios, planes con versiones, plantillas e impresión). **Unida a `main`.**
6. Checklist diario del cliente y adherencia. **Unida a `main`.**

Fase 2 completa, en ocho entregas (un PR cada una):

1. Entrenamiento: ejercicios con imágenes y videos de YouTube, rutinas del cliente con plantillas y registro de lo hecho. **Unida a `main`.**
2. Cuestionario semanal: plantillas con versiones, horario por cliente, respuestas en el portal, comparación de semanas y revisión. **Unida a `main`.**
3. Recordatorios y notificaciones: recordatorios del plan, la rutina, el agua y propios; avisos por push, correo o bandeja; trabajador de fondo con pg-boss. **Unida a `main`.**
4. Reportes de avance: reporte de cada cliente (mediciones, cumplimiento y cuestionario) con impresión a PDF, resumen de todos los clientes y «Mi avance» en el portal. **Unida a `main`.**
5. Citas: servicios, horario de atención de cada profesional, agenda del equipo, citas en la ficha del cliente, solicitudes desde el portal con espacios libres y recordatorio un día antes. **Unida a `main`.**
6. Guías para el cliente (tutorial de porciones): cómo pesar alimentos, tazas y cucharas, porciones con la mano, medidas caseras y agua; copias propias de cada organización, ilustraciones y «Guías» en el portal. **Unida a `main`.**
7. Datos del titular: exportación de los datos de un cliente en ZIP (la arma el trabajador), solicitudes del cliente sobre sus datos con plazo de respuesta, «Mis datos» en el portal y «Solicitudes» para el equipo. **Unida a `main`.**
8. Segundo factor: app autenticadora (TOTP) con códigos de recuperación, ingreso en dos pasos, «Mi cuenta» para activarlo y opción del dueño para exigirlo al equipo. **Unida a `main`.**

Fase 3 completa (sin dominios propios), un PR por parte:

1. Chat entre el cliente y su equipo: un chat por cliente, mensajes de texto, leído y no leído, avisos y bandeja «Mensajes». **Unida a `main`.**
2. Fotos de progreso: con consentimiento, subir desde la ficha o el portal, ver por pose y comparar dos fechas; se quitan la ubicación y los datos del teléfono. **Unida a `main`.**
3. Reportes de InBody: subir el PDF o el CSV de LookinBody, revisar lo leído y guardarlo como medición. **Unida a `main`.**
4. Sitio público y solicitudes de contacto: página de la organización en su dirección, formulario con aviso al equipo, bandeja «Interesados» y paso a prospecto. **Unida a `main`.**
5. IA de apoyo: resumen de avance del cliente como borrador que el profesional corrige, revisa o descarta; solo con consentimiento, sin nombre ni fechas, con tope de pedidos al mes. Proveedor por configuración, apagado por defecto. **Unida a `main`.** Queda apagada (`AI_PROVIDER=off`): el 18 dic Saul dijo que no la quiere con Claude y no hay otro proveedor elegido.
6. Cobro de mensualidades. **Unida a `main` y retirada el 18 dic (D139):** Saul aclaró que la prueba gratis y la elección de planes no van en el sistema; él consigue y monta cada clínica, y los planes irán más adelante en su página de negocio. Las tablas de cobro quedan sin uso.

Revisión de punta a punta (18 dic): se levantó el sistema completo y se recorrieron en un navegador los flujos del equipo y del portal. Se arreglaron la confirmación del correo, el Inicio (ahora muestra lo pendiente y los primeros pasos del dueño), el menú que escondía secciones, horas con doble punto, fechas en formato AAAA-MM-DD en avisos, precios y otros detalles de texto. **Unida a `main`.**

Diseño «Brote» (D141), pedido por Saul el 18 dic en lugar de «Pulso» (D138): todo blanco, verde como color principal, menú lateral blanco con buscador y grupos plegables. Se pasa al código por partes: tema y marco del panel, pantallas del panel, portal y sitio público. Desde el 18 dic los colores no se configuran por organización (D137, PR #31).

Interfaz final (D143), pedida por Saul el 18 dic: editores de rutinas y planes como tablero de arrastrar y soltar (biblioteca a la izquierda, una columna por sesión o tiempo de comida) y movimiento en todo el sistema (entradas suaves, esqueletos de carga). Sin cambios de API.

Horario por profesional (D146), pedido por Saul el 23 dic: cada quien pone sus horas, su almuerzo y cuánto dura cada cita, y el portal ofrece citas una detrás de otra sin el almuerzo. El mismo día pidió «Pedir una cita» al estilo Calendly: calendario del mes, horas del día y confirmación (D148). El 28 dic: citas para el mismo día y agenda por día con espacios libres (D152).

Cerrar y agendar (D154), pedido por Saul el 28 dic: en «Interesados», el botón pasa al interesado a cliente y le agenda su primera cita en una sola hoja; queda como prospecto hasta su primera consulta, y el acceso al portal se le da a mano desde la ficha.

Arranque del cliente (D144), pedido por Saul el 21 dic: guía paso a paso en la ficha y tablero de arranque en la lista de clientes, con el estado de cada paso sacado de los datos reales.

Formularios guiados (D147), pedidos por Saul el 23 dic: hoja lateral con pasos, avance, opciones con íconos, visto en vivo y celebración al guardar. Se pasa por partes: expediente y formulario del cliente (#53), resto de la ficha y agenda (#54), configuración y equipo (#56), y portal y entrada. El 28 dic (D150): al terminar «Objetivos y hábitos» sigue de una «Condiciones y antecedentes» (se puede saltar o agregar varias seguidas), y «Medicamentos y suplementos» pasó a la pestaña del plan alimenticio. Desde D156 es el único lugar de los suplementos: el editor del plan ya no tiene los suyos, y lo que lleva días va en el checklist y los recordatorios.

Secciones de la ficha por categoría (D151), pedidas por Saul el 28 dic: Resumen y cinco categorías (Salud, Plan y rutina, Seguimiento, Contacto, Documentos) que se despliegan al tocarlas; en el celular, una hoja desde abajo. Una sección nueva de la ficha se agrega a su grupo en `client-sections-nav.tsx`.

Botón «Volver» (D153), pedido por Saul el 28 dic: flecha a la izquierda y la palabra «Volver», igual en todas las pantallas (`components/back-button.tsx`). Toda pantalla nueva con vuelta atrás usa `BackButton`.

Plan alimenticio en tabla y «Editar versión» (D155), pedido por Saul el 28 dic: el plan se ve como tabla horizontal (una fila por tiempo de comida con su ícono, hora, días e intercambios, y sus opciones lado a lado con cada alimento, su medida, gramos y kcal), con el resumen del día arriba; el PDF sale en hoja A4 horizontal. «Editar versión» abre la versión siguiente del plan vigente en el editor y «Publicar» la deja vigente; la anterior pasa al historial. La medida se escribe ya multiplicada («2 tazas», no «1 × 1 taza», `portion-text.ts`), las líneas iguales se juntan al mostrarlas y el editor suma la cantidad si se agrega un alimento que ya está en la opción.

Consulta desde la cita (D157), pedida por Saul el 28 dic: «Iniciar consulta» en las citas de hoy (ficha y agenda) abre la hoja con la cita y la deja atendida; «Continuar consulta» si ya está abierta; «Finalizar consulta» en el aviso de la ficha y al completar el arranque; y el registro de cada consulta con su bitácora, sacado de `audit_log`. La cita en curso sigue en «Próximas» hasta que termina. El 29 dic (D161): la ficha muestra la «Cita vigente» (también la pedida por el portal) con «Iniciar consulta», y el tablero del arranque lleva la tarjeta «Consulta de hoy» de «Por hacer» a «En curso» y a «Listo».

Perfil de entrenador (D158), pedido por Saul el 29 dic: «Entrenamientos» muestra qué rutina tiene cada cliente que atiende y «Asignar entrenamiento» le deja vigente una plantilla a uno o varios de una vez; su Inicio muestra a quién le falta rutina. Cuenta de demostración `entrenador@demo.test`.

Campos de los ejercicios (D162), pedidos por Saul el 29 dic: en el editor de rutinas, casillas para elegir qué campos lleva cada tarjeta de ejercicio (series, repeticiones, descanso, bloque, carga, tempo, esfuerzo, tiempo, distancia e indicaciones). Es por persona del equipo y vale para todas sus rutinas y plantillas; ocultar un campo no borra lo que ya tenía, y el cliente ve solo lo que tiene valor.

Portal con inicio y «Dieta» (D163), pedido por Saul el 29 dic: abajo Inicio, Dieta, Entrenamiento y Mensajes. El inicio es el resumen de hoy y accesos directos a todo lo del cliente; «Dieta» (`/portal/dieta`) tiene la semana para ir a días anteriores, las calorías y los macros que se suman al marcar, y cada alimento con su ícono, porción, gramos, kcal y su propio check (al marcarlos todos la comida queda cumplida). El cliente baja en PDF su plan y su rutina vigentes desde «PDF» en Dieta y Entrenamiento (`/portal-imprimir/...`).

Entrenamiento por sesiones (D164), pedido por Saul el 29 dic: el cliente entrena variado, así que no hay vista por días. Cada sesión de la rutina es una tarjeta con sus ejercicios y un check por ejercicio; con todos marcados queda completada hoy. Arriba, las sesiones hechas en la semana; abajo, lo que entrenó en las últimas dos semanas (`GET /portal/training/week`). Un día fijo sale solo como «Sugerida». El PDF de la rutina va en A4 horizontal con una tabla por sesión (`features/training/week-view.tsx`, `pages/portal-print.tsx`).

Ventanas emergentes propias (D159), pedidas por Saul el 29 dic: las confirmaciones y los pedidos de texto ya no usan los cuadros del navegador sino `confirmDialog()` y `promptDialog()` (`components/confirm-dialog.tsx`). Toda confirmación nueva usa `confirmDialog`, nunca `window.confirm`.

Seguimiento del día (D160), pedido por Saul el 29 dic: botón «Seguimiento del día» en la ficha (con los movimientos de hoy) que abre lo que el cliente hizo cada día: comidas, suplementos, agua, entrenamiento, fotos que envió, cuestionario y mensajes, por hora. Reemplaza la sección «Cumplimiento» (`?seccion=dia`).

Demo sin servidor (D149), pedida por Saul el 27 dic para mostrar y vender el sistema desde el teléfono: la web real con respuestas grabadas, ver «Cómo está armado».

Dominios propios (`consultorio.com`): el 18 dic Saul los dejó para el futuro. No se construyeron; cada organización sigue en su subdominio. La tabla `organization_domains` solo está en `db/schema.sql`, sin migración.

## Stack

- Monorepo pnpm: `apps/api` (NestJS), `apps/web` (React + Vite), `packages/shared` (tipos, Zod, permisos, fórmulas).
- PostgreSQL 16+ con Drizzle ORM y migraciones SQL versionadas en `db/migrations`.
- Tailwind CSS + shadcn/ui, TanStack Query, React Hook Form, Recharts. PWA con Web Push.
- Archivos en almacenamiento S3 (MinIO en local). Correo SMTP (Mailpit en local).
- Trabajos de fondo con pg-boss (cola en Postgres), proceso `apps/api/src/worker.ts`.
- Local: `docker compose up` levanta Postgres, MinIO y Mailpit.

Versiones fijas en mayores probadas (decisión D14): NestJS 11, TypeScript 5.9, Vite 7, React Router 7, Vitest 3, Zod 4. Subir una mayor es un PR propio.

### Comandos

```bash
docker compose up -d                 # Postgres, MinIO, Mailpit
cp apps/api/.env.example apps/api/.env
pnpm install && pnpm --filter @sn/shared build
pnpm db:migrate && pnpm db:seed && pnpm db:seed:demo
pnpm dev                             # API :3000 y web :5173 → http://demo.localhost:5173
pnpm --filter @sn/api dev:worker     # trabajador de fondo (recordatorios, avisos, cuestionarios)
pnpm --filter @sn/api push:keys      # llaves VAPID para el push; van en apps/api/.env
pnpm --filter @sn/api plataforma     # proveedor: crear, listar, suspender y reactivar clínicas (D140)
pnpm typecheck && pnpm test          # las pruebas de la API recrean sistema_nutricional_test
pnpm test:e2e                        # pruebas de navegador (Playwright) contra la organización demo; levanta la API y la web
```

Sin Docker (por ejemplo, en una sesión en la nube): un Postgres 16 local con el rol `sn_owner` (superusuario, clave `sn_owner_dev`) sirve igual; las pruebas corren `db/docker/init-roles.sql` solas (para `pnpm dev` y `pnpm test:e2e` hay que correrlo a mano sobre `sistema_nutricional`).

Pruebas de navegador: `e2e/` con Playwright, proyectos `computadora` y `celular` (390 px). Usan la organización demo (`pnpm db:seed:demo`) y crean sus propios clientes. En CI corren en el trabajo `e2e`. Donde Playwright no puede bajar su Chromium (como en una sesión en la nube), `PW_CHROMIUM_PATH` apunta a otro, por ejemplo el de `@sparticuz/chromium` instalado fuera del repo.

### Cómo está armado

- **Base de datos:** `db/schema.sql` es el diseño completo de referencia; lo que se aplica son las migraciones de `db/migrations` (registro en `sn_migrations.applied`, con suma de verificación: una migración aplicada no se edita, se agrega otra). Catálogos en `db/seeds`.
- **Roles:** la API se conecta con `sn_api` (NOINHERIT). `DatabaseService.asTenant()` abre la transacción con `SET LOCAL ROLE sn_app` y el contexto de organización; `asSystem()` usa `sn_system`. `db.tx()` da la transacción activa; fuera de una transacción no hay permisos.
- **Peticiones:** `AuthGuard` valida el token (cookie `sn_at` o `Authorization: Bearer`). `TenantInterceptor` abre la transacción con RLS, vuelve a verificar el acceso y revisa `@RequirePermission(...)` y `@AllowKinds(...)`. Rutas sin sesión: `@Public()`.
- **Organización:** se reconoce por el subdominio (`OrganizationsService.resolveFromHost`).
- **Sin registro público (D142):** cada organización la monta el proveedor con `plataforma crear` (D140). En la dirección de la plataforma (`PLATFORM_WEB_URL`, en local `localhost:5173`) la web pregunta `GET /api/public/platform` (`PublicPlatformService`) y solo muestra un mensaje. Las pruebas montan organizaciones con `newOrganization()` de `apps/api/test/helpers.ts`.
- **Invitaciones:** `InvitationsService` (módulo `auth`) crea la cuenta y el enlace en una transacción de sistema; el enlace va a `/aceptar-invitacion?token=`. Al aceptar sin contraseña o sin correo confirmado se elige contraseña nueva y se cierran las sesiones.
- **Límites del plan:** los disparadores de la migración 0002 mantienen `organization_usage` y lanzan `plan_limit` (409 `plan_limit_reached`). No cuentes filas en el código.
- **Alcance de clientes:** `ClientsService.scope()`; otros módulos llaman a `clients.assertAccess(actor, clientId)` antes de tocar datos de un cliente.
- **Archivos:** `FilesService` es el único que toca la tabla `files`; guarda con `StorageService` (controladores `local` y `memory`; S3 aplazado, D35). Las pruebas usan `memory`.
- **Cifrado de columnas:** `FieldCryptoService` (módulo global) cifra la cédula y calcula su HMAC por organización. Llave en `DATA_ENCRYPTION_KEY`.
- **Expediente:** módulo `records` (hábitos, condiciones, medicamentos, consultas, documentos y consentimientos). Una consulta puede salir de una cita (`appointmentId`, D157): `ConsultationsService.create` llama a `AppointmentsService.attendForConsultation` (por eso `RecordsModule` importa `AppointmentsModule`) y `record()` arma su registro y bitácora con `AuditService.clientChanges` y `buildConsultationLog` (`schemas/records.ts`); una tabla nueva cuyos cambios deban salir en la bitácora va en `LOGGED_TABLES` y en `consultationLogEvent`. `ConsentsService.hasConsent()` es lo que usarán fotos e IA. Una decisión igual a la vigente (mismo texto y respuesta) da 409; `recordDecision` toma un candado por cliente y tipo (D145). Los medicamentos y suplementos con `days_of_week` van en el checklist y los recordatorios (D156): `scheduledMedications` y `medicationOnDay` los dan por día, `onMedicationsChanged` avisa al cambiar y `adoptPlanSupplements` recibe los de una plantilla.
- **Mediciones:** módulo `measurements`. Catálogo en `db/seeds/0002_mediciones.sql`; la API calcula los indicadores con `computeDerived` de `packages/shared/src/formulas` y guarda la fórmula de cada valor. Bitácora de valores con el disparador de la migración 0003.
- **Planes alimenticios:** módulo `nutrition`. `FoodsService` (base de alimentos, grupos de intercambio y medidas) y `MealPlansService` (planes del cliente y plantillas). Los cálculos están en `packages/shared/src/formulas/nutrition.ts`; un borrador se guarda completo y un plan publicado no se edita. `MealPlansService.activeFor()` da el plan vigente para el checklist. Base de alimentos en `db/seeds/0003_alimentos.sql` (USDA y los intercambios de la ADA, en 11 grupos) y `db/seeds/0004_alimentos_inciensa.sql` (INCIENSA). La tabla de INCAP no va en el repositorio: se carga con `pnpm db:import:foods --fuente incap archivo.csv` (D62).
- **Checklist y adherencia:** módulo `checklist`. Rutas del portal en `/portal/...` con `@AllowKinds('client')` (siempre sobre `actor.clientId`) y de lectura para el equipo en `/clients/:id/checklist` y `/clients/:id/adherence` (`adherence.read`). Cada marca recalcula la fila del día en `daily_adherence` con `adherenceScore` de `packages/shared/src/formulas/adherence.ts`. El plan de cada día sale de `MealPlansService.publishedBetween()`; los suplementos y medicamentos, de `RecordsService.scheduledMedications()` (D156), y no necesitan plan. Las particiones mensuales las crea `PartitionsService` (`apps/api/src/database`), al arrancar la API y el trabajador y una vez al día. Check por alimento (D163): `item_type = 'food'` con la línea del plan en `ref_id`, solo mientras la comida no está cumplida (`toggleFood`); las calorías y macros del día salen de `dayNutrition` (`schemas/checklist.ts`) y el portal los dibuja con `DietDayView` (`features/checklist/diet-day.tsx`).
- **Entrenamiento:** módulo `training`. `ExercisesService` (biblioteca, imágenes con `FilesService` y videos de YouTube; los de la plataforma no se editan), `RoutinesService` (rutinas del cliente y plantillas, como los planes alimenticios; `publishedBetween()` para el cumplimiento) y `WorkoutsService` (registro del portal en `/portal/training`, historial para el equipo y `adherenceCounts()`; `weekForClient` da lo registrado en la semana del portal, D164). `GET/PUT /training/editor-settings` dan los campos que cada persona ve en el editor (`routine_editor_settings`, D162; lista en `ROUTINE_EXERCISE_FIELDS`). `GET /training/clients` (clientes con su rutina y lo último que hicieron) y `POST /training/assignments` (copiar una plantilla a varios clientes y publicarla) son de «Entrenamientos» (D158); la hoja es `AssignSheet` (`features/training/assign-sheet.tsx`). Cada registro avisa a `checklist` con `onWorkoutChanged` para recalcular `daily_adherence`. Catálogo en `db/seeds/0005_ejercicios.sql`. Los helpers de YouTube están en `packages/shared/src/schemas/training.ts`.
- **Cuestionario semanal:** módulo `questionnaires`. `QuestionnaireTemplatesService` (la plantilla de la plataforma no se edita, se copia; versiones por `family_id`, publicar mueve los horarios a la versión nueva) y `QuestionnairesService` (horario por cliente, respuestas, comparación por llave de pregunta y revisión). El calendario (semana evaluada, próximo envío, hora en la zona de la organización) está en `packages/shared/src/formulas/questionnaire.ts` y la revisión de cada respuesta en `checkAnswer` (`schemas/questionnaire.ts`), que usan la API y el formulario. El trabajador crea el cuestionario de la semana a su hora con `sendDue()` y avisa; `ensureCurrent()` lo crea al abrir si el trabajador se atrasó (D82). Plantilla inicial en `db/seeds/0006_cuestionario.sql`. `ClientsService.accessibleClientCondition()` da el alcance de clientes para la lista «Por revisar».
- **Avisos:** módulo `notifications` (global). `NotificationsService.notify()` deja un aviso en la cola y la bandeja (con llave de deduplicación); `DispatchService.dispatchDue()` decide el canal según las preferencias (push con `PushService`, si no correo, si no solo bandeja). Rutas `/notifications` para cualquier sesión (bandeja, sin leer, preferencias, dispositivos). Sin llaves VAPID el push queda apagado; en pruebas `PUSH_TRANSPORT=memory`. Las fechas de `notifications` se llevan como texto (`created_at::text`) porque es la llave de partición y `Date` pierde los microsegundos.
- **Recordatorios:** módulo `reminders`. `RemindersService` regenera los del plan y la rutina al publicar (escucha a `MealPlansService` y `RoutinesService`), maneja los de agua y propios (`/portal/reminders` y `/clients/:id/reminders` con `reminders.manage`) y `fireDue()` avisa los que tocan si el cliente no ha marcado. El calendario está en `packages/shared/src/formulas/reminders.ts`.
- **Reportes:** módulo `reports`, sin tablas. `ReportsService` arma el reporte de un cliente (`/clients/:id/progress-report` y `/portal/progress-report`, con `from`/`to` o `days`) y el resumen de clientes (`/reports/clients`, con los filtros de la lista de clientes y `days` 7, 30 o 90) pidiendo los datos a `MeasurementsService.progress()`/`summaries()`, `ChecklistService.adherenceBetween()`/`summaries()` y `QuestionnairesService.reportBetween()`/`latestByClient()`. Cada parte sale según el permiso de leerla. La agrupación por semana está en `packages/shared/src/formulas/reports.ts`. Pantallas: pestaña «Avance» de la ficha, `/app/reportes`, `/portal/avance` y la hoja `/imprimir/clientes/:id/avance`. Las cifras del Inicio salen de `GET /reports/overview` (`teamOverview`, D165), nunca de una página de la lista; «Cuestionarios por revisar» se cuenta con `toReviewCount`, el mismo filtro de la lista.
- **Citas:** módulo `appointments`. `AppointmentsService` maneja servicios (`/services`, se configuran con `organization.manage`), el horario de cada profesional (`/appointments/availability/:membershipId`), la agenda (`/appointments`, `appointments.manage`; la de otros con `appointments.all`), las citas de la ficha (`/clients/:id/appointments`) y el portal (`/portal/appointments`: espacios libres, solicitar y cancelar). `GET /appointments/slots` da los espacios libres al equipo, sin anticipación (D154). Los espacios libres salen de `availableSlots` (`packages/shared/src/formulas/appointments.ts`) con el horario y las horas ocupadas de `app.professional_busy()` (el cliente no ve citas ajenas). La base impide dos citas confirmadas que se traslapen (`appointments_no_overlap`, 409). Cada profesional pone también su almuerzo y cuánto dura cada cita (`membership_booking_settings`, D146): `scheduleWindows` quita el almuerzo y pone las citas una detrás de otra, y `bookingDuration` hace que la duración de la persona mande sobre la del servicio. En el portal, `BookingFlow` (`features/appointments/booking.tsx`) pide la cita en dos pasos: profesional, calendario del mes y hora, y luego el resumen (D148). Sin anticipación mínima por defecto: cada profesional la elige en su horario (`min_notice_minutes`, D152). La agenda del panel deja tocar cada día y muestra sus citas y espacios libres (D152). Las reglas del portal están en `APPOINTMENT_RULES`. El trabajador manda el recordatorio 24 h antes con `remindDue()`. Las asistentes no son profesionales: no tienen agenda propia.
- **Guías:** módulo `learning`. `LearningService` maneja `learning_resources`, un catálogo: las de la plataforma (`db/seeds/0007_guias.sql`, con `code`) no se editan; copiar una crea la propia con `based_on_id`, que la reemplaza en el portal aunque esté sin publicar (D95). Rutas `/learning-resources` (equipo; escribir con `learning.manage`) y `/portal/learning-resources` (solo publicadas). El texto se revisa con `parseGuide` (`packages/shared/src/schemas/learning.ts`) y la web lo dibuja con `GuideBody` sin HTML; las ilustraciones son SVG en `apps/web/src/features/learning/illustrations.tsx`.
- **Datos del titular:** módulo `privacy`. `PrivacyService` maneja `data_export_requests` y `data_subject_requests`. Rutas del portal `/portal/privacy/...`, de la ficha `/clients/:id/privacy/...` y la lista del equipo `/privacy/requests` (todas con `privacy.manage` para el equipo). La exportación la arma el trabajador con `processExports()`: pide su parte a cada módulo con `exportData(orgId, clientId)` (un módulo nuevo con datos del cliente debe agregar el suyo) y guarda el ZIP con `buildZip` (`apps/api/src/common/zip`); `expireExports()` la retira a los 7 días. Las reglas están en `PRIVACY_RULES` y el plazo en días hábiles en `addBusinessDays` (`packages/shared`).
- **Segundo factor:** `MfaService` (módulo `auth`, tablas solo de `sn_system`): secreto TOTP cifrado con `FieldCryptoService`, códigos con `apps/api/src/common/auth/totp.ts`, y códigos de recuperación con hash. `AuthService.login` devuelve una sesión o un reto (`MfaChallenge`, `verify` o `setup`); se completa en `/auth/mfa/verify` o `/auth/mfa/setup` y `/auth/mfa/setup/confirm`. «Mi cuenta» usa `/account/mfa` (`AccountMfaController`, sin transacción de organización). El dueño lo exige al equipo con `/organization/security` (`organizations.require_member_mfa`); `refresh` cierra las sesiones del equipo sin segundo factor cuando se exige. Reglas en `MFA_RULES` (`schemas/mfa.ts`).
- **Chat:** módulo `messaging`. `MessagingService` maneja `conversations` (una por cliente, se crea con el primer mensaje; `last_message_by` dice quién escribió último), `conversation_participants` (hasta dónde leyó cada persona) y `messages` (particionada por mes, solo texto, sin editar ni borrar). Rutas del equipo `/conversations` (bandeja y contador) y `/clients/:id/messages` (`messages.manage`), y del portal `/portal/messages`. Las páginas van por cursor `(created_at, id)` con `before` y `after`; la web pregunta por mensajes nuevos cada 5 s (D106). Se avisa solo el primer mensaje sin leer de cada persona. Reglas en `MESSAGE_RULES` (`schemas/messaging.ts`).
- **Fotos de progreso:** módulo `photos`. `PhotosService` maneja `progress_photos` (archivo en `files` con `purpose = 'progress_photo'`). Todo pasa por `ConsentsService.hasConsent(..., 'progress_photos')`: sin consentimiento el equipo no ve nada y nadie sube. Rutas `/clients/:id/photos` (`photos.read`, `photos.manage`) y `/portal/photos`. `stripImageMetadata` (`modules/storage/strip-metadata.ts`) quita EXIF, XMP y comentarios antes de guardar; la web achica y re-guarda la foto con `preparePhoto`. Retirar oculta, no borra. Reglas en `PHOTO_RULES` (`schemas/photos.ts`).
- **Reportes de InBody:** módulo `device-reports`. `DeviceReportsService` maneja `device_reports` (archivo en `files` con `purpose = 'device_report'`) y lee el catálogo `device_report_formats`. Los lectores están en `readers.ts` (`readInbodyLines` para el texto del PDF, que saca `pdfLines` con pdfjs, y `readLookinBodyCsv`, que rechaza archivos con varias mediciones); no dependen de la base. Rutas `/clients/:id/device-reports` (`measurements.read` y `measurements.write`): subir, ver el archivo, `confirm` (llama a `MeasurementsService.create` con `deviceReportId`) y `discard`. Nada entra a mediciones sin confirmar. Reglas y medidas que se leen en `schemas/device-reports.ts`.
- **Sitio público:** módulo `site`. `SiteService` maneja `public_sites` (una fila por organización; se configura en «Configuración › Sitio público» con `organization.manage`) y `leads` (solicitudes, `leads.manage`). Rutas `/site`, `/leads` (lista por cursor, contador, cambiar estado y `convert`, que crea el cliente como prospecto con `source = 'public_site'` y, con `appointment`, su primera cita confirmada en la misma transacción: D154) y las públicas `GET /api/public/site` y `POST /api/public/leads` (`@Public`, 5 por minuto, campo trampa y sin duplicados en 10 minutos). La web muestra el sitio en `/` de la dirección de la organización y manda a `/ingresar` si no está publicado. Reglas en `SITE_RULES` (`schemas/site.ts`). El trabajador borra cada día las solicitudes descartadas de 90 días y las abiertas de un año (`purgeStale`).
- **IA de apoyo:** módulo `ai`. `AiService` arma el resumen de avance con `ReportsService.progressForMember()` y `buildProgressInput` (`progress-input.ts`: sin nombre, ids ni fechas de calendario) y llama al proveedor detrás de `AiProvider` (`AI_PROVIDER`: `off` por defecto, `anthropic` o `memory` en pruebas; el de pruebas guarda los pedidos para revisar qué se mandó). Exige `ConsentsService.hasConsent(..., 'ai_processing')` y el permiso `ai.use`. La sesión trae `features.ai` (D145): con la IA apagada la ficha no muestra «Apoyo IA». Cada pedido va a `ai_requests` sin el contenido; los bloqueados y las fallas se guardan en su propia transacción con `db.asTenant` porque la de la petición se deshace. El tope del mes es `app.plan_limit(org, 'ai_requests_month')` o `AI_MONTHLY_LIMIT`, y lo usado sale de `app.ai_requests_used()` (el disparador de `ai_requests` suma). El resultado queda en `ai_summaries` como borrador: corregir, `review` y `discard` (nada se borra). Rutas `/clients/:id/ai/...`; la web lo dibuja con `parseAiText` (`schemas/ai.ts`), sin HTML. Reglas en `AI_RULES`.
- **Seguimiento del día (D160):** módulo `activity`, sin tablas. `ActivityService.dayForMember` pide el día (zona de la organización) a `ChecklistService`, `WorkoutsService`, `PhotosService.uploadedBetween`, `QuestionnairesService.submittedBetween` y `MessagingService.teamDigest`, cada uno solo con su permiso (si no, null). Ruta `GET /clients/:id/day-activity?date=` (`clients.read`). `buildDayEvents` y `dayTotals` (`packages/shared/src/schemas/day-activity.ts`) dan los movimientos por hora y las cifras. Web en `features/activity`: `DayActivitySection` (sección `dia` de la ficha, con `AdherenceTrend` abajo) y el botón del encabezado. Algo nuevo que haga el cliente en el día (por ejemplo, una medición desde el portal) se agrega aquí y en `buildDayEvents`.
- **Arranque del cliente (D144):** módulo `onboarding`, sin tablas. `OnboardingService` pide por lotes a cada módulo lo suyo (`ConsentsService.recordConsentsGranted`, `RecordsService.intakeProgress`, `ConsultationsService.countsByClient`, `MeasurementsService.sessionCounts`, `MealPlansService.planStateByClient`, `RoutinesService.routineStateByClient`, `QuestionnairesService.activeScheduleClients`, `AppointmentsService.nextByClient`) y arma los pasos con `buildOnboarding` (`packages/shared/src/schemas/onboarding.ts`, donde están los pasos, su orden y su pestaña). Solo pide lo que quien consulta puede ver. Rutas `GET /clients/:id/onboarding` y `GET /onboarding/clients` (la lista de clientes la usa). Web en `features/onboarding`: `OnboardingGuide` y `OnboardingStrip` en la ficha, `OnboardingBoard` en «Tablero de arranque» y la planta `Sprout`. Un paso nuevo es una entrada en `ONBOARDING_STEPS`, su dato en `OnboardingFacts` y su ícono en `STEP_LOOK`.
- **Sin prueba ni cobro (D139):** una organización nace activa (`OrganizationsService.createOrganization`), sin suscripción y por eso sin límites de plan (`app.plan_limit` da NULL; la IA usa `AI_MONTHLY_LIMIT`). Solo el proveedor la suspende y eso deja fuera a todos (`organizationAccess` en `packages/shared`). No hay pantalla de planes ni permiso `billing.manage`; `plans`, `subscriptions`, `invoices` y `payments` se conservan sin uso (migración 0021).
- **Herramienta del proveedor (D140):** `ProvisioningService` (módulo `auth`, rol `sn_system`, sin rutas HTTP) y el script `apps/api/src/database/scripts/plataforma.ts`: `crear` (organización activa, roles base e invitación a la dueña con `InvitationsService.ownerInvitation`; repetirlo la reenvía), `listar`, `suspender --motivo` y `reactivar`. Cada cambio queda en `audit_log` con `actor_type = 'platform'`.
- **Trabajador:** `apps/api/src/worker.ts`, pg-boss con su propio pool en `sn_system` y esquema `pgboss` (migración 0009). Cola `cada-minuto`: `sendDue` (cuestionarios), `fireDue` (recordatorios), `remindDue` (citas), `processExports` (exportaciones) y `dispatchDue` (envío). Cola `cada-dia`: particiones, `expireExports` y `purgeStale` (solicitudes del sitio). Se compila antes de correr.
- **Diseño:** «Brote» (D141), blanco y verde. Variables en `apps/web/src/index.css`: `--primary` verde para acciones, enlaces y lo activo, `--accent` verde vivo solo para logros y lo marcado (siempre con `text-accent-foreground`), `--attention` rojo para alertas y contadores, `--ink` (superficie verde clara para tarjetas destacadas y lo elegido), etiquetas suaves `info-soft` y `violet-soft`, y sus versiones `-soft`. Una sola letra, Inter (Fontsource, dentro de la app). El marco del panel (`layouts/app-shell.tsx`) tiene menú blanco con buscador y grupos plegables, y el encabezado con migas, título, fecha y hora; `PageHeader` no repite el título de la sección en la computadora (`layouts/shell-title.ts`).
- **Formularios (D147):** `components/form`: `FormSheet` (hoja con `<dialog>`, por pasos con `steps` o de un solo paso) y `FormPage` (lo mismo en la página), `FormBlock` para agrupar campos sin otra caja, `ChoiceTiles`, `ChoiceChips`, `MultiChips`, `ScalePicker`, `NumberStepper`, `SwitchField`, `FileDrop`, `PasswordInput`, `PasswordStrength`, `ProgressRing` y `filledShare`. Al guardar, `celebrate({ title, description, big })` (`big` con confeti cuando algo queda completo); `CelebrationHost` está montado en `main.tsx`. `FormField` con `group` es un grupo de opciones; con `hint`, una ayuda. Cada paso dice `done` y `hasError` (los campos con error de ese paso). El botón de guardar del último paso lleva `data-final` (se terminó, no fue «Guardar ahora»); `altSubmit` pone otro botón de guardar a su lado, como «Guardar y agregar otra» (D150). Formulario nuevo = este estilo, nunca un formulario dentro de una tarjeta con borde.
- **Ventanas emergentes (D159):** `components/confirm-dialog.tsx`: `confirmDialog({ title, description, confirmLabel, tone: 'danger' })` da `Promise<boolean>` y `promptDialog({ title, label, defaultValue })` da el texto o `null`; `ConfirmHost` está montado en `main.tsx`. `tone: 'danger'` para lo que no se deshace (rojo, foco en «Cancelar»). Nunca `window.confirm`, `window.prompt` ni `alert`.
- **Tablero (D143):** `components/board/board.tsx` (`Board`, `BoardColumn`, `BoardBox`, `BoardCard`, `LibraryItem`, con `@dnd-kit`) y `editor-toolbar.tsx` (`EditorToolbar`, `DaysPicker`). Lo usan `RoutineEditor` y `PlanEditor`. Las tarjetas solo se toman por su agarradera para que los campos se puedan usar. Animaciones y `skeleton` en `index.css`; `Loading` (`components/loading.tsx`) en lugar de «Cargando…».
- **Web push:** `apps/web/public/sw.js` y `manifest.webmanifest`; `src/lib/push.ts` registra el service worker y la suscripción. En iPhone el push solo funciona con la app agregada a la pantalla de inicio.
- **Errores de la base:** `apiErrorFromDb` traduce `plan_limit`, llaves únicas y foráneas a 409, y CHECK o textos mal formados a 400. Un error se registra siempre con `safeErrorSummary(err)`, nunca con `err.message` (D166): el de Drizzle trae los parámetros de la consulta.
- **Lotes del trabajador:** cada fila va en `db.savepoint(...)` para que una que falla no trabe a las demás (D166).
- **Barrera del portal:** toda tabla con `client_id` lleva `client_scope` (o `team_only` si el portal no la usa); `rls.test.ts` lo revisa.
- **Demo sin servidor (D149):** carpeta `demo/`. `seed-rich.mjs` llena la organización demo con una clínica completa por la API (más `generated-history.sql` para el historial); `record.mjs` recorre cada pantalla con Playwright como dueña, nutricionista, entrenador y cliente y guarda lo que respondió la API en `demo/fixtures/*.json` (no escribe nada en la base); `build-demo.mjs` compila la web con `vite build --mode demo` y deja todo en `apps/web/dist-demo` (sitio estático). En modo demo (`VITE_DEMO=1`, puesto por `vite.config.ts`) la entrada es `src/demo/entry.ts`: `clock.ts` corre el reloj al día de la grabación (`DEMO_DAY`), `mock.ts` contesta `/api/...` con lo grabado y `demo-ui.tsx` pone el selector de vista (`/demo`) y el botón para cambiarla; el enrutador va en memoria. Para actualizarla tras cambios: levantar API y web, `node demo/seed-rich.mjs`, `node demo/record.mjs`, cambiar `DEMO_DAY` al día de la grabación y `node demo/build-demo.mjs`.
- **Datos de prueba:** `provisionOrganization()` en `apps/api/src/database/scripts/fixtures.ts`.
- **Pruebas de RLS:** `apps/api/test/rls.test.ts` falla si una tabla con `organization_id` no tiene RLS forzado.
- **Scripts que usan servicios de Nest** se compilan antes de correr (tsx no emite los metadatos de los decoradores).

## Reglas que no se rompen

### Organizaciones y seguridad
1. Toda tabla de una organización lleva `organization_id`; su llave primaria es `(organization_id, id)` y sus llaves foráneas son compuestas.
2. Toda petición corre dentro de una transacción que fija `app.org_id`, `app.user_id` y, en el portal del cliente, `app.client_id`. Nunca se consulta fuera de ese contexto con el rol `sn_app`.
3. RLS es la segunda barrera, no la única: los servicios igual filtran por organización y permisos.
4. Solo los módulos `auth`, `platform` y el trabajador usan el rol `sn_system` (sin RLS), y siempre fijan la organización de cada trabajo.
5. Tabla nueva de organización = política RLS en la misma migración (`app.enable_tenant_rls`) + caso en `apps/api/test/rls.test.ts` si tiene reglas propias (la revisión general la cubre sola).
6. Datos clínicos no se borran: se archivan. La bitácora `audit_log` es de solo inserción.
7. Fotos de progreso e IA exigen consentimiento vigente del tipo correspondiente.
8. Nunca registrar en logs datos de salud, cédulas, contraseñas ni tokens.

### Rendimiento
1. Índices que empiezan por `organization_id` y luego cliente y fecha.
2. Paginación por cursor (keyset); nunca `OFFSET` en listas que crecen.
3. Reportes desde tablas de resumen (`daily_adherence`) o índices de series, nunca recorriendo el historial crudo.
4. Nada de `count(*)` sobre tablas grandes para límites: usar `organization_usage`.
5. Tablas que crecen sin fin van particionadas por mes.
6. Sin N+1: cargar hijos por lotes.
7. Toda consulta nueva sobre una tabla grande lleva su `EXPLAIN` en la descripción del PR.

### Modelo de datos
- Planes alimenticios y rutinas publicados no se editan en estructura: se crea una versión nueva.
- Mediciones: una fila por valor en `measurement_values`; una medida nueva es una fila en `metric_definitions`, no una columna.
- Campos propios de cada profesional: `custom_field_definitions` + columna `custom_fields` (JSONB).
- Fórmulas (IMC, % grasa, GEB) en `packages/shared`, versionadas; el resultado se guarda con la fórmula usada.
- Estados como `text` + `CHECK`, no `ENUM`.

### Código
- Identificadores, tablas y columnas en inglés; textos de pantalla, mensajes de error al usuario y documentación en español (es-CR).
- Monolito modular: un módulo no consulta tablas de otro; usa su servicio.
- Validación con Zod compartida entre API y frontend.
- Los colores y las letras son los del tema, iguales para todas las organizaciones (D137); la marca es solo el nombre y el logo. Nunca colores fijos en componentes: usar las variables CSS.
- Pruebas: unidades para fórmulas y reglas; API para permisos y aislamiento entre organizaciones.

## Forma de trabajo

- Cada tarea se trabaja en una rama de trabajo y se sube sin preguntar.
- Cada entrega va en un PR con resumen, decisiones, cómo probar y los `EXPLAIN`. Desde el 16 dic Saul autorizó que Claude una los PR a `main` sin esperarlo mientras el sistema está en construcción; igual se le reporta cada entrega.
- Al terminar cada tarea: resumen corto de lo hecho y de lo que necesita decisión.
- Cambios de arquitectura o del modelo de datos se anotan en `docs/arquitectura.md` (tabla de decisiones) en el mismo PR.

## Fases

1. **Base:** organizaciones, prueba y suspensión, cuentas y roles, marca, expediente con campos configurables, consentimiento, consultas, mediciones y cálculos, alimentos, planes alimenticios con PDF, checklist diario y adherencia, bitácora.
2. **Seguimiento:** entrenamiento, cuestionario semanal, recordatorios y push, citas, reportes, tutorial de porciones, exportación de datos, segundo factor.
3. **Crecimiento:** chat, fotos de progreso, InBody, sitio público, IA de apoyo. El cobro de mensualidades se retiró (D139); dominios propios quedan a futuro.

Cada tabla de `db/schema.sql` dice su fase en `COMMENT ON TABLE`.
