# Arquitectura

Plataforma web para nutricionistas, entrenadores y sus clientes, pensada para alquilarse a muchas organizaciones y para venderse como instalación independiente. Este documento explica cómo está armada y por qué. El modelo de datos está en [base-de-datos.md](base-de-datos.md) y el esquema completo en [`db/schema.sql`](../db/schema.sql).

Estado: **diseño para revisión**. Todavía no hay código de aplicación.

---

## 1. Objetivos que guían el diseño

1. **Ninguna consulta lenta**, aunque haya miles de clientes y años de historial y bitácoras.
2. **Ninguna organización ve datos de otra**, aunque el código tenga un error.
3. **El mismo código** sirve para el alquiler (muchas organizaciones en una base) y para la compra (una organización en su propio servidor).
4. **Datos de salud protegidos desde el día uno** (Ley 8968 de Costa Rica): consentimiento, bitácora de accesos, cifrado.
5. **Fácil de mantener por una persona**: pocas piezas, un solo lenguaje (TypeScript), un monolito modular en lugar de microservicios.
6. **Adaptable sin tocar la base**: campos configurables, catálogos, colores y logo por organización.

## 2. Modelo comercial y despliegue

| | Opción A · Alquiler mensual | Opción B · Compra de contado |
|---|---|---|
| Quién paga el hosting | El proveedor (lo incluye en lo que cobra a cada clínica, fuera del sistema, D139) | El comprador |
| Base de datos | Una sola, compartida, separada por `organization_id` + RLS | Propia del comprador |
| Organizaciones en la base | Muchas | Una (o las que el comprador quiera) |
| Código | El mismo | El mismo |
| Variable | `DEPLOYMENT_MODE=saas` | `DEPLOYMENT_MODE=standalone` |

En modo `standalone` quien instala crea su única organización con `pnpm --filter @sn/api plataforma crear` (D140); la herramienta no deja crear una segunda. Ni en un modo ni en el otro hay registro público (D141). Nada más cambia.

**¿Por qué no una base por organización en el alquiler?** Con 30 organizaciones serían 30 bases que migrar, respaldar y vigilar, y un error de migración a medias deja versiones distintas. Postgres maneja cientos de millones de filas con buenos índices. Como cada fila lleva `organization_id` y los ids son UUID globales, sacar a una organización grande a su propia base después es un `pg_dump` filtrado, sin cambiar código. Ese traslado se puede ofrecer como extra.

**Crecimiento futuro:** las llaves primarias empiezan por `organization_id`, que es el requisito de Citus (Postgres distribuido). Si algún día una sola base no alcanza, se reparte por organización sin rediseñar tablas.

## 3. Tecnologías

| Capa | Elección | Por qué |
|---|---|---|
| Lenguaje | TypeScript en todo el proyecto | Un solo lenguaje y tipos compartidos entre API y pantallas |
| Repositorio | Monorepo con pnpm workspaces | Backend, frontend y código compartido en un solo PR |
| Backend | NestJS (Node 22 LTS) | Módulos, inyección de dependencias, guards e interceptores para permisos y auditoría |
| Base de datos | PostgreSQL 16+ | RLS, particiones, JSONB, búsqueda por similitud |
| Acceso a datos | Drizzle ORM + migraciones SQL versionadas | Tipado fuerte sin ocultar el SQL; RLS, particiones e índices parciales se escriben en SQL directo, cosa que Prisma y TypeORM manejan mal |
| Validación | Zod (esquemas compartidos API y frontend) | Una sola definición de cada formulario |
| Trabajos de fondo | pg-boss (cola sobre Postgres) | Recordatorios, cierre del día, PDFs y correos sin instalar Redis; el comprador de la opción B solo necesita Postgres |
| Archivos | Almacenamiento compatible con S3 (MinIO en local; Cloudflare R2, DigitalOcean Spaces o similar en producción) | Fotos, PDFs y videos fuera de la base, con URLs firmadas |
| Frontend | React 19 + Vite + TypeScript | |
| Estilos y componentes | Tailwind CSS + shadcn/ui (Radix) | Diseño moderno y accesible; los colores son variables CSS del tema (D137) |
| Datos en pantalla | TanStack Query + React Hook Form + Zod | Caché, reintentos y formularios validados |
| Gráficos | Recharts | Evolución de peso, composición corporal y adherencia |
| App instalable | PWA (vite-plugin-pwa) + Web Push con VAPID | Notificaciones en Android y en iPhone (iOS 16.4+ si la app está instalada en la pantalla de inicio) |
| Correo | SMTP (Mailpit en local; Amazon SES, Resend o similar en producción) | Respaldo de las notificaciones push |
| PDF | HTML a PDF con Chromium headless (Playwright) en el trabajador | El PDF del plan usa el mismo diseño y la marca de la organización |
| Entorno local | Docker Compose: Postgres, MinIO, Mailpit | Todos corremos lo mismo |
| Pruebas | Vitest (unidades), Supertest (API), Playwright (pantallas) | |

## 4. Estructura del repositorio (planificada)

```
/
├── apps/
│   ├── api/                 NestJS: API REST + trabajador de fondo
│   │   └── src/
│   │       ├── main.ts      entrada de la API
│   │       ├── worker.ts    entrada del trabajador (pg-boss)
│   │       ├── common/      contexto de organización, guards, interceptores, errores
│   │       ├── database/    conexión, transacción con RLS, esquema Drizzle
│   │       └── modules/     un módulo por dominio (ver sección 5)
│   └── web/                 React: panel del profesional, portal del cliente y sitio público
├── packages/
│   └── shared/              tipos, esquemas Zod, catálogo de permisos y fórmulas nutricionales
├── db/
│   ├── schema.sql           diseño completo de referencia
│   ├── migrations/          migraciones versionadas (se aplican en orden)
│   ├── seeds/               catálogos: métricas, grupos de alimentos, alimentos, músculos, ejercicios
│   └── tests/               pruebas del esquema (RLS, restricciones)
├── docs/                    arquitectura, base de datos, decisiones
├── docker-compose.yml
└── CLAUDE.md
```

## 5. Backend: monolito modular

Un solo proceso de API y un proceso trabajador, con el mismo código. Cada dominio es un módulo de NestJS con tres capas: **controlador** (HTTP y validación), **servicio** (reglas del negocio) y **repositorio** (consultas). Un módulo nunca consulta las tablas de otro: le pide al servicio de ese módulo. Así cada módulo se puede reescribir o separar sin romper los demás.

| Módulo | Contenido | Fase |
|---|---|---|
| `auth` | Registro, acceso, sesiones, recuperación de contraseña, invitaciones, segundo factor | 1 (2FA en 2, listo) |
| `platform` | Organizaciones (activas desde que se crean, sin prueba ni plan, D139), suspensión por el proveedor | 1 |
| `iam` | Miembros, roles, permisos, equipo de atención | 1 |
| `branding` | Logo, colores, dominio | 1 |
| `files` | Subida y descarga con URLs firmadas, cuotas de almacenamiento | 1 |
| `clients` | Perfil, expediente, condiciones, medicamentos, campos configurables, documentos | 1 |
| `consents` | Textos de consentimiento y decisiones del cliente | 1 |
| `consultations` | Historial de consultas | 1 |
| `measurements` | Mediciones, métricas y cálculos | 1 |
| `nutrition` | Alimentos, porciones, planes, plantillas, PDF del plan | 1 |
| `adherence` | Checklist diario, agua, suplementos, resumen de adherencia, cierre del día | 1 |
| `audit` | Bitácora de accesos y cambios | 1 |
| `training` | Ejercicios con imágenes y videos, rutinas, plantillas, sesiones hechas | 2 (lista) |
| `questionnaires` | Cuestionario semanal, plantillas con versiones, horario por cliente, respuestas y revisión | 2 (lista) |
| `notifications` | Push, correo, bandeja de avisos, preferencias y envío | 2 (lista) |
| `reminders` | Recordatorios del plan, la rutina, el agua y propios, y cuándo avisar | 2 (lista) |
| `appointments` | Servicios, horario de atención de cada profesional, agenda del equipo, citas de cada cliente, solicitudes desde el portal y recordatorio un día antes | 2 (lista) |
| `learning` | Guías para el cliente: cómo pesar alimentos, medir porciones con tazas, medidas caseras y la mano, y el agua del día. Las de la plataforma se copian para ajustarlas | 2 (lista) |
| `reports` | Reporte de avance de cada cliente (mediciones, cumplimiento y cuestionario), resumen de todos los clientes e impresión a PDF. Sin tablas propias: pide los datos a los servicios de cada módulo | 2 (lista) |
| `privacy` | Exportación de los datos de un cliente (ZIP que arma el trabajador) y solicitudes del cliente sobre sus datos | 2 (lista) |
| `messaging` | Chat entre el cliente y su equipo: un chat por cliente, mensajes de texto, leído y no leído, avisos | 3 (lista) |
| `photos` | Fotos de progreso con consentimiento: subir, ver por pose y comparar dos fechas; quita la ubicación y los datos del teléfono | 3 (lista) |
| `device-reports` | Reportes de InBody: lee el PDF de la hoja de resultados o el CSV de LookinBody; el profesional revisa y confirma antes de que entre a las mediciones | 3 (lista) |
| `site` | Sitio público de la organización (presentación, servicios, contacto y formulario) y solicitudes de contacto («Interesados»), que se convierten en clientes prospecto | 3 (lista) |
| `ai` | IA de apoyo: resumen de avance de un cliente como borrador que el profesional corrige, revisa o descarta; solo con consentimiento, sin nombre ni fechas, con tope de pedidos al mes y registro de cada pedido | 3 (lista) |
| `billing` | Facturas y pagos de la mensualidad. Retirado con D139: el cobro va fuera del sistema; las tablas quedan sin uso | 3 (retirado) |

### 5.1 Una petición, de principio a fin

1. **Organización:** se resuelve por el dominio (`clinica-x.tuapp.com` o un dominio propio) con `app.resolve_organization()`. El proveedor no tiene panel web: maneja las organizaciones con la herramienta `plataforma` en el servidor (D140).
2. **Autenticación:** token de acceso JWT de 15 minutos en cookie `httpOnly` y token de renovación rotativo (guardado como hash en `user_sessions`). Contraseñas con argon2id.
3. **Autorización:** un guard revisa el permiso que pide la ruta (`@RequirePermission('nutrition.plans.write')`) contra el rol del miembro. Para profesionales con permiso "solo mis clientes", el servicio filtra por `client_care_team`.
4. **Transacción con contexto:** un interceptor abre una transacción y fija `app.org_id`, `app.user_id` y, si quien navega es un cliente, `app.client_id`. Desde ahí Postgres filtra solo, por RLS.
5. **Auditoría:** los disparadores registran cada cambio en tablas clínicas con el usuario del contexto; la API registra las lecturas de expediente, fotos y exportaciones.

### 5.2 Roles de la base de datos

| Rol | Uso | RLS |
|---|---|---|
| `sn_owner` | Migraciones; dueño de las tablas | No aplica |
| `sn_app` | Toda petición web | Sí. No puede leer contraseñas ni sesiones, ni modificar la bitácora, ni cambiar suscripciones |
| `sn_system` | Autenticación, herramienta del proveedor y trabajador (recordatorios de todas las organizaciones) | No; el código fija el contexto por cada trabajo |

`sn_app` tiene `statement_timeout = 5s`: una consulta que se pasa falla en lugar de frenar a los demás, y se corrige.

### 5.3 Trabajos de fondo (trabajador)

| Trabajo | Frecuencia |
|---|---|
| Cuestionarios semanales que tocan y vencimiento; recordatorios vencidos (`reminder_rules.next_fire_at <= now()`); envío de avisos en cola (cola `cada-minuto`, en ese orden) | Cada minuto |
| Cierre del día de adherencia por zona horaria | Cada hora (pendiente, D58) |
| Crear particiones de los próximos meses (cola `cada-dia`) | Diario |
| Limpiar archivos pendientes, sesiones vencidas y notificaciones viejas | Diario |
| PDFs, exportaciones, lectura de InBody, resúmenes de IA | A pedido |

Los trabajos toman filas con `FOR UPDATE SKIP LOCKED`, así varios trabajadores pueden correr a la vez sin repetir avisos.

## 6. Frontend

Una sola aplicación React con tres áreas, cada una cargada por separado para que el portal del cliente pese poco en el teléfono:

- **Panel del profesional** (`/app`): clientes, expediente, mediciones, planes, rutinas, reportes, configuración.
- **Portal del cliente** (`/portal`): plan vigente, checklist del día, rutina vigente, cuestionario, progreso, mensajes. Pensado primero para teléfono.
- **Herramienta del proveedor** (`pnpm --filter @sn/api plataforma`, en el servidor, sin pantalla): montar una clínica e invitar a su dueño, listar, suspender y reactivar (D140).

**Marca por organización.** Cada organización pone su nombre visible y su logo (Configuración › Marca). Los colores y las letras son los del tema de la plataforma, iguales para todas (D137): están en `apps/web/src/index.css` como variables CSS que usan shadcn/ui y los componentes, que nunca llevan colores fijos. Sin logo se muestran las iniciales del nombre.

**Instalable.** Es una PWA: se instala en la pantalla de inicio, abre a pantalla completa y recibe push. El sitio público (fase 3) se arma por ahora en el navegador con los datos de `/api/public/site`; generarlo como páginas estáticas para que Google lo indexe mejor queda para cuando haya dominios propios (D120).

## 7. Seguridad y privacidad (Ley 8968)

- **Aislamiento:** RLS en todas las tablas de organización, llaves foráneas compuestas con `organization_id` y pruebas automáticas que intentan leer y escribir en otra organización.
- **Portal del cliente:** una política restrictiva adicional hace que un cliente solo vea filas con su propio `client_id`, aunque la API se equivoque.
- **Consentimiento:** textos versionados y cada decisión guardada con fecha, medio e IP. Fotos e IA exigen su consentimiento específico.
- **Cifrado en tránsito:** HTTPS en todo; HSTS.
- **Cifrado en reposo:** disco de la base y respaldos cifrados (lo da el proveedor de hosting); archivos privados en el almacenamiento.
- **Cifrado de columna:** cédula y secretos de segundo factor con AES-256-GCM en la aplicación (llave fuera de la base). La cédula guarda además un HMAC para buscar duplicados sin descifrar.
- **Bitácora:** de solo inserción; la app no puede editarla ni borrarla. Registra cambios, lecturas de expediente y fotos, exportaciones, accesos fallidos y cambios de permisos.
- **Derechos del titular:** acceso, rectificación, supresión y exportación con registro y plazo de respuesta.
- **Suspensión:** cambia el estado de la organización, bloquea el acceso y no borra nada. Al cancelar se ofrece exportación y se aplica la política de conservación que se defina.
- **IA:** solo con consentimiento; se envía lo mínimo necesario; el resultado es un borrador que el profesional revisa. No diagnostica.
- **Contraseñas y sesiones:** argon2id, bloqueo tras intentos fallidos, segundo factor con app autenticadora para cualquier cuenta, que el dueño puede exigir al equipo, límite de peticiones en acceso y registro.

## 8. Rendimiento: reglas que no se rompen

1. Toda tabla de organización tiene índices que empiezan por `organization_id`, y luego cliente y fecha cuando aplica.
2. Listas largas se paginan por cursor (keyset: "dame los 50 siguientes después de esta fecha"), nunca con `OFFSET`.
3. Los reportes leen tablas de resumen (`daily_adherence`) o índices de series (`measurement_values`, `questionnaire_answers`), nunca recorren el historial crudo.
4. Nada de `count(*)` sobre tablas grandes para límites o contadores: se usan `organization_usage` y contadores mantenidos.
5. Tablas que crecen sin fin (checklist, bitácora, mensajes, notificaciones) están particionadas por mes. Consultar "este mes" solo toca una partición, y archivar datos viejos es desconectar una partición, no un `DELETE` masivo.
6. Sin consultas N+1: el repositorio trae los hijos de un plan en una sola consulta por nivel.
7. Toda consulta nueva sobre una tabla grande lleva su `EXPLAIN` en el PR.
8. `pg_stat_statements` activo en producción para ver las consultas más pesadas.
9. Cuando haga falta: PgBouncer delante de Postgres y una réplica de lectura para reportes.

## 9. Respaldos y continuidad

- Postgres administrado con respaldo diario y recuperación a cualquier minuto (PITR) de al menos 7 días; en la opción B se documenta pgBackRest.
- Almacenamiento de archivos con versionado.
- Prueba de restauración trimestral.
- Metas iniciales sugeridas: 99,5 % de disponibilidad mensual, respuestas de la API bajo 300 ms en el 95 % de los casos.

## 10. Fases de trabajo

**Fase 1 · Base del producto:** organizaciones, suspensión manual (la prueba de 15 días se retiró con D139), cuentas y roles, marca por organización, expediente completo con campos configurables y documentos, consentimiento, consultas, mediciones con cálculos, alimentos, planes alimenticios con PDF, checklist diario del cliente (comidas, agua, suplementos) con adherencia, bitácora.

**Fase 2 · Seguimiento:** entrenamiento (ejercicios, rutinas, sesiones hechas), cuestionario semanal, recordatorios y push, citas, reportes y gráficos, tutorial de porciones, exportación de datos y derechos del titular, segundo factor.

**Fase 3 · Crecimiento:** chat, fotos de progreso, lectura de InBody, sitio público con solicitudes de contacto, IA de apoyo. El cobro de mensualidades se construyó y se retiró con D139 (va fuera del sistema). Los dominios propios quedan a futuro (D135).

El esquema ya contiene las tablas de las tres fases para que ninguna fase obligue a rehacer otra; las migraciones de cada fase solo crean lo suyo.

## 11. Decisiones registradas

| # | Decisión | Estado |
|---|---|---|
| D1 | Una base compartida con RLS para el alquiler; el mismo código para instalación independiente | Aprobada |
| D2 | La cuenta que alquila es una organización con varios profesionales y roles | Aprobada |
| D3 | Expediente con columnas fijas + campos configurables en JSONB | Aprobada |
| D4 | Archivos en almacenamiento S3; videos primero como enlaces de YouTube | Aprobada |
| D5 | PWA con push web y correo de respaldo | Aprobada |
| D6 | React + Tailwind + shadcn/ui en lugar de Vue | Aprobada |
| D7 | Tres fases en el orden de la sección 10 | Aprobada |
| D8 | Drizzle ORM + migraciones SQL a mano | Aprobada |
| D9 | Cola de trabajos en Postgres (pg-boss), sin Redis al inicio | Aprobada |
| D10 | Una cuenta por correo, que puede estar en varias organizaciones | Aprobada |
| D11 | Cifrado de columna solo para cédula y secretos; notas clínicas protegidas por RLS, bitácora y disco cifrado | Aprobada |
| D12 | Planes alimenticios por intercambios, por menú con alimentos, o ambos; el profesional escoge en cada plan (`meal_plans.plan_type`) | Aprobada |
| D13 | Nombres de tablas y código en inglés; pantallas y documentación en español | Propuesta |
| D14 | Versiones fijas en mayores probadas: NestJS 11, TypeScript 5.9, Vite 7, React Router 7, Vitest 3, Zod 4. Se sube de mayor en un PR propio | Propuesta |
| D15 | Sesión con token de acceso de 15 min y token de renovación rotativo de 30 días, ambos en cookies httpOnly solo del subdominio. Si se reutiliza un token ya rotado se cierran todas las sesiones (con 30 s de gracia para dos pestañas). Bloqueo de 5 intentos por 15 min | Propuesta |
| D16 | La organización se reconoce por el subdominio (`demo.localhost` en desarrollo). `app.resolve_organization` ignora el puerto. En instalación independiente siempre es la única organización | Propuesta |
| D17 | La API se conecta con `sn_api` (NOINHERIT, sin permisos propios); cada transacción toma `sn_app` o `sn_system` con `SET LOCAL ROLE` y fija su `statement_timeout` | Propuesta |
| D18 | **Cambio al modelo de datos:** `user_sessions.session_kind` (`member` o `client`). Una persona que es del equipo y también cliente entra con un perfil y puede cambiar al otro | Aprobada |
| D19 | `audit_log` es de solo inserción también para `sn_system`. Las particiones mensuales las crea una función `SECURITY DEFINER`; la API la llama al arrancar y una vez al día hasta que exista el trabajador | Propuesta |
| D20 | Catálogo inicial de permisos y cuatro roles base: dueño (todo), nutricionista, entrenador y asistente (sin datos clínicos). Cada organización puede ajustarlos | Propuesta |
| D21 | El acceso se vuelve a verificar en cada petición (miembro activo, organización vigente): desactivar a alguien o suspender una organización corta el acceso enseguida, no al vencer el token | Propuesta |
| D22 | Pruebas de RLS automáticas en `apps/api/test/rls.test.ts`: revisan que toda tabla con `organization_id` tenga RLS forzado y prueban el aislamiento. `db/tests` queda para la prueba manual del esquema de referencia | Propuesta |
| D23 | Los contadores de `organization_usage` (profesionales y clientes activos) los mantienen disparadores `SECURITY DEFINER` (migración 0002), que también frenan el alta que pase el límite del plan con el error `plan_limit` (la API responde 409 `plan_limit_reached`). La fila del contador queda bloqueada: dos altas a la vez no se pasan del límite | Propuesta |
| D24 | El registro de organizaciones se abre solo en la dirección de la plataforma (`PLATFORM_WEB_URL`) o, en instalación independiente, mientras no exista la organización. Un correo que ya tiene cuenta debe dar la contraseña de esa cuenta. Se envía un enlace para confirmar el correo. Todavía no hay casilla de términos y privacidad porque falta el texto | Reemplazada por D141 |
| D25 | Las invitaciones (al equipo y al portal del cliente) viven en el módulo de autenticación: la transacción de la organización revisa el permiso y una transacción de sistema aparte crea la cuenta y el enlace. El enlace vence en 7 días y solo sirve en la organización que invita | Propuesta |
| D26 | Aceptar una invitación con una cuenta sin contraseña o con el correo sin confirmar obliga a elegir contraseña nueva y cierra las sesiones de esa cuenta. Así nadie se queda con una cuenta registrando antes el correo de otra persona | Propuesta |
| D27 | Reglas del equipo: nadie se desactiva ni cambia su propio rol, solo una dueña toca a otra dueña o da ese rol, siempre queda al menos una dueña activa y nadie da permisos que no tiene. El rol de dueña no se edita | Propuesta |
| D28 | Sin el permiso `clients.all`, cada profesional ve los clientes que atiende como principal o en el equipo de atención; los demás responden 404. Abrir la ficha de un cliente queda en la bitácora | Propuesta |
| D29 | **Cambio al modelo de datos:** `clients.search_text` incluye nombre, número de expediente y correo sin tildes, y `clients_list_idx` ordena con la intercalación `es-x-icu` (Á junto a A, Ñ después de N) para la paginación por cursor. Con RLS, `LIKE` no es *leakproof* y Postgres no usa el índice de trigramas: la búsqueda recorre solo los clientes de la organización (18 ms con 50 000). Si una organización crece mucho más, se agrega una función de búsqueda `SECURITY DEFINER` | Propuesta |
| D30 | Archivos: por ahora almacenamiento local (desarrollo) o en memoria (pruebas); el de S3/MinIO llega con los documentos del expediente (entrega 3). El logo sube como imagen PNG, JPG o WebP de hasta 1 MB, se reconoce por su contenido y no se acepta SVG. Se sirve público con caché permanente porque su dirección cambia con cada logo nuevo | Propuesta |
| D31 | La cédula cifrada del cliente se deja para la entrega 3, junto con el resto del expediente | Hecha en D32 |
| D32 | La cédula se cifra con AES-256-GCM en la API. La llave maestra es `DATA_ENCRYPTION_KEY` (32 bytes en base64, obligatoria en producción y fuera de la base); de ella salen, con HKDF, una llave para cifrar y otra para el HMAC que detecta cédulas repetidas dentro de la organización sin descifrar. Se guarda sin puntos ni guiones y en mayúsculas, se muestra enmascarada en la ficha y nunca llega a la bitácora. Cambiar la llave exige volver a cifrar (pendiente para cuando haga falta) | Propuesta |
| D33 | Un solo dueño de los archivos: `FilesService` crea, lee y retira filas de `files` y objetos del almacenamiento. Marca, documentos y, más adelante, fotos lo usan; nadie más toca la tabla. Cada archivo se reconoce por su contenido (PDF, PNG, JPG o WebP), no por su nombre | Propuesta |
| D34 | Los documentos del expediente se suben y se descargan a través de la API (hasta 10 MB) en lugar de URLs firmadas: así cada descarga pasa por permisos, alcance del cliente y bitácora. Se sirven con `Content-Disposition` y `nosniff`, sin caché. Si el volumen lo pide, se pasa a URLs firmadas de pocos minutos sin cambiar las pantallas | Propuesta |
| D35 | El almacenamiento S3/MinIO se aplaza a la entrega de despliegue: en esta sesión no hay Docker para probarlo. Por ahora `local` (desarrollo) y `memory` (pruebas). Corrige D30 | Propuesta |
| D36 | Consentimientos: cada organización redacta y publica sus textos (no hay plantilla de la plataforma hasta tener el texto legal revisado). Un texto publicado no se edita: se crea una versión nueva y los clientes la vuelven a autorizar. Cada decisión guarda texto, versión, medio, fecha, IP y quién la anotó. Faltar el de datos personales o el de datos de salud muestra un aviso en la ficha, pero no bloquea: bloquear dejaría a la clínica sin poder anotar la primera consulta | Propuesta |
| D37 | Una consulta cerrada no se edita (409); lo que falte se anota en una consulta nueva. Las condiciones y los medicamentos no se borran: se desactivan | Propuesta |
| D38 | Alérgenos: catálogo fijo en `packages/shared` (`ALLERGENS`). Una alergia, intolerancia o restricción guarda el código en `client_conditions.code`; los alimentos usarán los mismos códigos para avisar al armar el plan | Propuesta |
| D39 | Los campos propios ya se pueden definir para tres partes del expediente: datos del cliente, objetivos y hábitos, y consultas | Propuesta |
| D40 | Catálogo de mediciones de la plataforma en `db/seeds/0002_mediciones.sql` (34 métricas: peso y talla, circunferencias, pliegues, composición por equipo, signos vitales e indicadores calculados). La semilla actualiza nombres, rangos y orden sin duplicar. Una organización puede agregar las suyas; una propia con el mismo código reemplaza a la de la plataforma en su catálogo | Propuesta |
| D41 | Los indicadores (IMC, gasto basal y total, densidad y % de grasa por pliegues, masa grasa y magra, índices cintura-cadera y cintura-talla) los calcula la API al guardar, con `packages/shared/src/formulas`. Cada valor guarda su fórmula en `formula_code` y la sesión la versión (`FORMULA_SET_VERSION`). Al corregir una sesión se recalcula con la versión vigente | Propuesta |
| D42 | Gasto basal con Mifflin-St Jeor por defecto o Harris-Benedict revisada (Roza y Shizgal), a elección en cada medición; el gasto total multiplica por el factor del nivel de actividad anotado en Objetivos y hábitos. Sin sexo, fecha de nacimiento, talla o nivel de actividad no se inventa: se salta y la pantalla dice qué faltó | Propuesta |
| D43 | Si en una sesión no se mide la talla, el IMC y el gasto basal usan la última talla anotada antes de esa fecha, y la respuesta lo indica | Propuesta |
| D44 | % de grasa por pliegues con Durnin y Womersley (cuatro pliegues) y Siri, solo desde los 17 años. La masa grasa usa ese resultado y, si no hay pliegues, el % medido por equipo; `formula_code` dice cuál. La clasificación del IMC de la OMS se muestra solo a mayores de 18 (los menores necesitan percentiles, aún no incluidos) | Propuesta |
| D45 | Bitácora de valores de medición con su propio disparador (migración 0003), porque `measurement_values` no tiene `id`: registra la sesión como entidad y el código de la métrica con valor anterior y nuevo. Los valores de una sesión recién creada no se repiten (ya queda el alta de la sesión) | Propuesta |
| D46 | Las mediciones no se borran. "Corregir" cambia valores, fecha o notas; una medida vacía quita ese valor y queda en la bitácora | Propuesta |
| D47 | Base de alimentos de la plataforma en `db/seeds/0003_alimentos.sql`: grupos de intercambio y 40 alimentos comunes en Costa Rica con valores de referencia de USDA SR por 100 g y sus medidas caseras. La semilla actualiza sin duplicar y nunca borra. La tabla y los intercambios quedaron definidos en D62 | Aprobada |
| D48 | Cada organización puede ajustar el aporte de un intercambio (kcal y macros por grupo) sin tocar la base: se guarda una fila propia del grupo con el mismo código. Los alimentos siguen apuntando al grupo de la plataforma | Propuesta |
| D49 | Los alimentos de la plataforma no se editan; se copian como alimento propio. Una medida casera que ya está en un plan no se puede quitar (409) | Propuesta |
| D50 | Cada línea del plan guarda al guardar sus gramos, kcal y macros (`packages/shared/src/formulas/nutrition.ts`, versión `NUTRITION_FORMULA_VERSION`), así el plan no cambia si alguien corrige el alimento. Los mililitros se cuentan como gramos | Propuesta |
| D51 | Un borrador o una plantilla se guarda completo: cada guardado reemplaza sus tiempos, opciones, líneas y suplementos (son pocas filas y evita conciliar cambios). Un plan publicado no se edita (409); para cambiarlo se crea una versión nueva copiándolo | Propuesta |
| D52 | Publicar un plan archiva el vigente: su fecha final queda en el día anterior al inicio del nuevo (o en su propio inicio, si empezó hoy). El nuevo empieza hoy en la zona horaria de la organización si no trae fecha. Las versiones se numeran por cliente | Propuesta |
| D53 | Los avisos de alergias, intolerancias y restricciones se calculan al leer el plan, cruzando `foods.allergen_codes` con las condiciones activas del cliente. Avisan; no impiden guardar ni publicar, porque el profesional decide | Propuesta |
| D54 | El PDF del plan se hace desde una página de impresión con la marca de la organización y «Guardar como PDF» del navegador. Generar el PDF en el servidor (para mandarlo por correo) queda para cuando haga falta | Propuesta |
| D55 | La lista de alimentos lee la base de la plataforma y los propios por separado, cada uno con su índice parcial ordenado por nombre sin tildes, y los mezcla en la API (migración 0004). Con un solo `IS NULL OR = organización` Postgres leía la tabla entera | Propuesta |
| D56 | Los identificadores de las filas del plan se generan en la API (UUIDv7, `apps/api/src/common/ids.ts`) para insertar tiempos, opciones y líneas por lotes en un solo viaje cada uno | Propuesta |
| D57 | Las particiones mensuales que vienen (`checklist_entries`, `audit_log`, `notifications`) las crea `PartitionsService` (módulo `database`, rol `sn_system`) al arrancar la API y el trabajador, y luego el trabajador una vez al día. Una partición por defecto recibe cualquier fecha sin partición propia, para que marcar o avisar nunca falle | Propuesta |
| D58 | El cierre nocturno del día queda para el trabajador de fondo. Mientras tanto, la consulta de adherencia completa los días con plan sin marcas como planificado y nada cumplido, calculándolos de los planes del cliente; `is_closed` queda en falso | Propuesta |
| D59 | Nota del día (`adherence-v1`, `packages/shared/src/formulas/adherence.ts`): promedio ponderado de comidas 60 %, agua 25 % y suplementos 15 % (entrenamiento 40 % cuando exista), solo de las partes planificadas ese día. «No lo comí» cuenta como no cumplido y el agua de más no compensa. Se guarda con su versión en `daily_adherence.score_formula` | Propuesta |
| D60 | El cliente marca hoy y hasta 2 días atrás (en la zona horaria de la organización), nunca el futuro. El profesional solo ve; no marca por el cliente | Propuesta |
| D61 | Desmarcar o quitar un registro de agua borra esa marca. No es un dato clínico sino la casilla que el cliente corrige el mismo día; el resumen del día se recalcula al instante | Propuesta |
| D62 | Saul aprobó (17 dic) la propuesta de tabla e intercambios. **Intercambios:** valores de las listas de la ADA, que la Escuela de Nutrición de la UCR enseña junto con las colombianas; lácteos (descremados 100 kcal, semidescremados 120, enteros 160) y proteínas (magras 45, semigrasas 75, grasas 100) separados por su grasa, en 11 grupos. Los códigos `dairy` y `protein` se conservan para los planes guardados (ahora son descremados y semigrasas). Leche descremada con 2 g de grasa y azúcares con 60 kcal y 15 g de carbohidratos, para que cuadren las kcal. **Alimentos:** los 70 costarricenses de la tabla de INCIENSA (2006, macronutrientes y fibra) en `db/seeds/0004_alimentos_inciensa.sql`, con su grupo como clasificación inicial. **INCAP:** su tabla se vende, así que sus datos no van en el repositorio público: se cargan en cada instalación con `pnpm db:import:foods --fuente incap archivo.csv` desde un archivo de quien tenga la licencia. Cada alimento de la plataforma se identifica por fuente y código (índice único de la migración 0006) | Aprobada |
| D63 | **Biblioteca de ejercicios.** La de la plataforma (46 ejercicios en `db/seeds/0005_ejercicios.sql`, con llave estable `code`) no se edita: cada organización crea los suyos o una copia propia. Las imágenes y videos son de la organización aunque el ejercicio sea de la plataforma, así cada equipo arma su material sin tocar el de los demás. `exercises.video_url` del diseño queda sin uso: los videos van en `exercise_media` | Propuesta |
| D64 | **Videos solo de YouTube**, por enlace. Se acepta cualquier forma del enlace (youtu.be, watch, shorts, embed) y se guarda normalizado a `https://www.youtube.com/watch?v=…`. Se muestra incrustado con `youtube-nocookie.com` y solo cuando la persona toca «Ver video», para que la página no llame a YouTube mientras nadie lo pide. Videos alojados por nosotros quedan para después (`exercise_media.file_id` ya existe) | Propuesta |
| D65 | **Imágenes de ejercicios:** PNG, JPG o WebP de hasta 2 MB, guardadas con `FilesService` (`purpose = 'exercise_media'`, sin cliente) y entregadas por la API en `/api/exercise-media/:id/file` al equipo y al portal. Para que el cliente las lea, la política restrictiva de `files` se partió en lectura (deja pasar esos archivos sin cliente) y escritura (igual que antes). Hasta 10 imágenes y videos por ejercicio | Propuesta |
| D66 | **Rutinas como los planes alimenticios:** borrador que se guarda completo, publicar archiva la vigente (su `valid_to` queda en ayer), versiones por cliente, plantillas (`client_id` NULL) y copia desde plantilla o rutina anterior. Una sesión tiene una máscara de días (`days_of_week`, lunes = bit 1); 0 es una sesión libre que el cliente hace cuando quiera. Una sesión lleva de 1 a 30 ejercicios con series, repeticiones, carga, descanso, tempo y bloque (A1, A2 para superseries) | Propuesta |
| D67 | **Registro del cliente:** hoy y hasta 2 días atrás, como el checklist. Un registro por sesión y día (se reemplaza al volver a guardar): completa, incompleta o «no la hice», con series hechas por ejercicio (repeticiones y kilos), esfuerzo percibido 1-10, cuánto le gustó 1-5, minutos y comentario. Borrar el registro lo quita, como desmarcar en el checklist (D61). El equipo solo lee | Propuesta |
| D68 | **Entrenamiento en el cumplimiento** (`adherence-v1`, sin cambiar la fórmula): planificados = sesiones de la rutina vigente cuyo día cae ese día; hechos = sesiones registradas como completas o incompletas ese día (las libres suman si se hacen, pero no se exigen). `daily_adherence` guarda `routine_id`, `workouts_planned` y `workouts_done`. El módulo `training` avisa a `checklist` con un oyente para recalcular el día, sin que los módulos dependan en círculo | Propuesta |
| D69 | Permisos nuevos: `training.exercises.manage`, `training.routines.read` y `training.routines.write`. El entrenador tiene los tres; el nutricionista puede ver las rutinas; el dueño, todo. La migración 0007 se los da a los roles base de las organizaciones que ya existen | Propuesta |
| D70 | **Cuestionario de la plataforma y propios.** La plataforma trae uno inicial (`weekly_checkin`, 8 preguntas: cómo se sintió, energía, sueño, cumplimiento del plan y del entrenamiento en escala 1-10, y tres de texto libre) que no se edita: cada organización hace una copia y la ajusta. Una plantilla tiene versiones que comparten `family_id`; por familia hay a lo sumo una publicada y un borrador. Publicar retira la versión anterior y pasa a la nueva los horarios que la usaban. Cada pregunta tiene una llave (`key`) que se conserva entre versiones, así se comparan semanas aunque la plantilla cambie | Aprobada |
| D71 | **Un horario por cliente:** cuestionario, día de la semana, hora (en la zona horaria de la organización), cada cuántas semanas (1 a 8, contadas desde `starts_on`), plazo para contestar (1 hora a 14 días; 2 días por defecto) y activo o en pausa. Por defecto, domingo a las 6 p. m. | Aprobada |
| D72 | **Semana evaluada:** el cuestionario evalúa la semana que termina el día antes del envío; `period_start` es el lunes de esa semana. Hay una respuesta por cliente y semana, sea cual sea la versión de la plantilla | Aprobada |
| D73 | **Hasta que exista el trabajador de fondo (entrega 3),** el cuestionario de la semana se crea al abrir el portal o la ficha del cliente, solo si su envío ya pasó, sigue abierto y es posterior a la creación del horario (lo anterior se manda con «Enviar ahora»). Al abrir también se marcan «sin contestar» los vencidos. El trabajador hará lo mismo a la hora de cada envío y mandará el aviso | Reemplazada por D82 |
| D74 | **Respuestas:** el cliente puede corregirlas hasta que vence el plazo o hasta que el profesional las revisa. «Enviar ahora» abre el de la semana si no existe o si venció sin contestar. Las notas de la revisión son del equipo; el cliente no las ve | Aprobada |
| D75 | **Por revisar:** lista de lo contestado y no revisado de los clientes que cada quien atiende (el mismo alcance de `ClientsService`), la más reciente primero, por cursor `(submitted_at, id)`. `ClientsService.accessibleClientCondition()` da ese alcance a otros módulos sin que consulten la tabla de clientes | Aprobada |
| D76 | Permisos nuevos: `questionnaires.read` y `questionnaires.manage` (configurar el horario, las plantillas y revisar). Nutricionista, entrenador y dueño tienen los dos; la migración 0008 se los da a los roles base de las organizaciones que ya existen | Aprobada |
| D77 | **Trabajador de fondo** (`apps/api/src/worker.ts`, `pnpm --filter @sn/api worker`): Nest sin HTTP más pg-boss 12 con su propio pool en el rol `sn_system` (`JOBS_POOL_MAX`). El esquema `pgboss` lo crea la migración 0009, no pg-boss. Dos colas con política `exclusive` (nunca dos corridas a la vez): `cada-minuto` y `cada-dia` (03:15). Si una corrida falla, la siguiente la reemplaza; no hay reintentos | Propuesta |
| D78 | **Cuándo suena un recordatorio:** hora, días de la semana (máscara, lunes = bit 0) y margen de 0 a 240 minutos, en la zona horaria de la organización. Si la comida, el suplemento, el agua o la sesión ya están marcados, no avisa. Si el trabajador se atrasó más de 2 horas, ese aviso se salta. Un aviso por recordatorio y día (llave de deduplicación) | Propuesta |
| D79 | **De dónde salen:** al publicar un plan alimenticio o una rutina se regeneran los recordatorios de sus comidas, suplementos y sesiones que tengan hora, y se conserva si estaban apagados y su margen, buscando por nombre. Una versión nueva trae las horas y los días del plan nuevo. Los del plan no se renombran ni se borran, solo se apagan o se les cambia hora y días. Agua y propios: los crea el cliente o el equipo (`reminders.manage`), hasta 30 por cliente. El cliente sin acceso al portal no recibe nada | Propuesta |
| D80 | **Avisos:** una fila por aviso en `notifications`, que es a la vez la bandeja y la cola. El canal se decide al enviar: push si la persona tiene un dispositivo y lo quiere para esa categoría; si no, correo si lo quiere; si no, queda solo en la bandeja. Por defecto, push en todo y correo solo para cuestionarios, planes y avisos de la cuenta (no para recordatorios ni mensajes). Push con Web Push y llaves VAPID (`pnpm --filter @sn/api push:keys`); sin llaves, el push queda apagado y todo va por correo o bandeja. Un dispositivo que el servicio de push da por perdido se revoca solo | Propuesta |
| D81 | **Envío:** el trabajador reserva avisos con `FOR UPDATE SKIP LOCKED` moviendo `scheduled_for` 5 minutos (si el proceso muere, otro los retoma). El correo se reintenta hasta 3 veces. Las horas de silencio quedan en la tabla sin uso por ahora. En la bandeja cada quien ve solo sus avisos (política restrictiva `own_rows`); los dispositivos se registran con `app.register_push_subscription` (`SECURITY DEFINER`), porque una suscripción puede pasar de una cuenta a otra en el mismo navegador | Propuesta |
| D82 | **Cuestionario con el trabajador** (reemplaza D73): el trabajador crea el cuestionario a la hora de su envío y le avisa al cliente; abrir el portal o la ficha lo sigue creando si el trabajador se atrasó. Los vencidos pasan a «sin contestar» cada minuto. Al equipo de atención se le avisa solo la primera vez que el cliente envía; corregir respuestas no vuelve a avisar. En una organización suspendida el horario avanza sin crear ni avisar | Propuesta |
| D83 | Permiso nuevo `reminders.manage` (ver y ajustar los recordatorios de un cliente) para nutricionista, entrenador y dueño; la migración 0009 se lo da a los roles base de las organizaciones que ya existen | Propuesta |
| D84 | **Reportes sin tablas propias:** el módulo `reports` arma todo con lo que ya guardan los otros módulos (índice de series de `measurement_values`, `daily_adherence` y `questionnaire_responses`), pidiéndolo a sus servicios. En el reporte de un cliente, cada medida compara el inicio (la última medición del día de inicio o antes; si no hay, la primera dentro del rango) con el final (la última del rango) y solo salen las medidas con datos en el rango; gráfico para peso, % de grasa y cintura. El cumplimiento se agrupa por semana (lunes) y el día de hoy no cuenta. Del cuestionario salen las preguntas de escala y número: primera, última y promedio de las semanas contestadas. Rango de hasta 366 días; sin fechas, los últimos días hasta hoy en la zona de la organización | Propuesta |
| D85 | **Resumen de clientes y permisos:** la lista de Reportes usa los filtros y el cursor de la lista de clientes (búsqueda, estado, «solo mis clientes») más el período (7, 30 o 90 días que ya terminaron) y carga los datos de toda la página en una consulta por parte. El cumplimiento promedia solo los días con registro y dice cuántos son. Cada parte (mediciones, cumplimiento, cuestionario) sale si el rol tiene el permiso de leerla; el resto queda vacío. No se filtra ni ordena por cumplimiento o peso, porque eso obliga a recorrer todos los clientes. El cliente ve su propio reporte completo en el portal («Mi avance») | Propuesta |
| D86 | **PDF del reporte:** como el del plan alimenticio, una hoja con la marca de la organización que se imprime o se guarda como PDF desde el navegador (`/imprimir/clientes/:id/avance`), sin generar PDF en el servidor | Propuesta |
| D87 | **Citas solo de clientes por ahora:** `appointments.client_id` es obligatorio y no hay `lead_id`. El visitante del sitio público (fase 3) pedirá citas cuando exista `leads`; entonces se agrega la columna en otra migración | Propuesta |
| D88 | **Solicitud y confirmación:** el cliente pide la cita desde el portal y queda «Por confirmar»; el profesional (o la asistente) la confirma, la cambia o la rechaza con un motivo. Las citas que crea el equipo quedan confirmadas. Una solicitud ya ocupa su espacio para otros clientes, pero solo las confirmadas se protegen en la base contra traslapes (dos confirmadas no se cruzan) | Propuesta |
| D89 | **Reglas del portal:** pedir con al menos 2 horas de anticipación y hasta 30 días adelante; a lo sumo 3 citas abiertas por cliente; el cliente cancela solo hasta 24 horas antes de una cita confirmada (una solicitud la retira cuando quiera); pueden pedir los clientes activos y los prospectos; solo con profesionales de su equipo de atención | Propuesta |
| D90 | **Horario de atención:** franjas por día de la semana en la hora de la organización, con un paso entre espacios (30 minutos de entrada). La cita dura lo que dice el servicio; sin servicio, 60 minutos. Los espacios libres se calculan en `packages/shared` (`availableSlots`), igual para la API y la pantalla | Propuesta |
| D91 | **Avisos de citas:** categoría nueva «Citas» (push y correo de entrada). El cliente recibe la confirmación, los cambios, la cancelación y un recordatorio 24 horas antes (el trabajador, una vez por cita; si cambia la hora, vuelve a avisar). El profesional recibe las solicitudes y las cancelaciones del cliente | Propuesta |
| D92 | **Permisos:** `appointments.manage` (su propia agenda y las citas de sus clientes) para nutricionista, entrenador y dueño; `appointments.all` (la agenda de todo el equipo) para el dueño y la asistente. La asistente no atiende citas: no aparece como profesional. Los servicios se configuran con `organization.manage` | Propuesta |
| D93 | **Espacios ocupados sin ver citas ajenas:** el cliente no puede leer las citas de otros (RLS), así que la función `app.professional_busy()` (SECURITY DEFINER, solo dentro de la organización actual y hasta 62 días) devuelve únicamente las horas ocupadas de un profesional, sin datos de nadie | Propuesta |
| D94 | **Guías como catálogo con texto sencillo:** `learning_resources` sigue el modelo de los catálogos (las de la plataforma con `organization_id` NULL, de solo lectura; las propias de cada organización). El contenido se escribe con un formato sencillo (títulos, listas, negritas, consejos, tablas e ilustraciones) que `parseGuide` (`packages/shared`) convierte en bloques; la web los dibuja con componentes, nunca como HTML, y no admite enlaces ni imágenes externas | Propuesta |
| D95 | **Una copia reemplaza a la guía de la plataforma:** copiar una guía de la plataforma crea una propia sin publicar con `based_on_id`; desde ese momento el portal de esa organización ya no muestra la de la plataforma, aunque la copia siga sin publicar. Así una organización también oculta una guía que no quiere. Borrar la copia la devuelve | Propuesta |
| D96 | **Ilustraciones de la plataforma, sin subir imágenes:** las guías usan dibujos SVG incluidos en la web (balanza, tazas, cucharas, porciones con la mano, vaso, plato) que toman el color de la marca. Subir fotos propias queda para después | Propuesta |
| D97 | **Permiso `learning.manage`:** escribir, copiar, publicar y borrar guías propias, para dueño, nutricionista y entrenador. Cualquier miembro del equipo las lee. Hasta 100 guías propias por organización | Propuesta |
| D98 | **Exportación de un cliente en ZIP:** el cliente (en «Mis datos») o el equipo (pestaña «Privacidad») la piden; el trabajador la arma en segundo plano y avisa cuando está lista. Trae `datos.json` (todo lo del cliente, con llaves en español y la cédula legible), los documentos del expediente y un `LEEME.txt`. Cada módulo entrega su parte con `exportData()`, para no leer tablas ajenas. No incluye la bitácora ni datos de otras personas | Aprobada |
| D99 | **Reglas de la exportación:** el archivo se puede descargar durante 7 días y luego el trabajador lo retira; hasta 3 exportaciones por cliente al día; cada descarga queda en la bitácora (`export`). Si falla, se reintenta hasta 3 veces | Aprobada |
| D100 | **Solicitudes sobre los datos:** acceso, rectificación, supresión, portabilidad y retiro del consentimiento. Se responden en 5 días hábiles (sin sábados ni domingos; los feriados no se descuentan) y la fecha límite se guarda al recibirla. Hasta 5 abiertas por cliente. Cerrar exige una respuesta que el cliente ve; se avisa al equipo a cargo cuando llega una y al cliente cuando se cierra. Permiso `privacy.manage` para dueño y nutricionista. El plazo legal (Ley 8968) lo debe confirmar un abogado | Aprobada |
| D101 | **Pendiente para después:** la exportación de toda la organización espera a que exista la cancelación (cobro, fase 3). La supresión no borra nada sola por ahora: los datos clínicos se archivan y el equipo resuelve cada caso a mano y lo anota | Aprobada |
| D102 | **Segundo factor con app autenticadora (TOTP, RFC 6238):** SHA-1, pasos de 30 s, 6 números, acepta un paso antes y uno después. El secreto se cifra con la llave de columnas y el mismo código no sirve dos veces. Al activarlo se entregan 10 códigos de recuperación de un solo uso (solo se guarda su hash) y se pueden pedir nuevos. Sin SMS ni correo como segundo factor | Aprobada |
| D103 | **Quién lo usa:** cualquier cuenta lo puede activar en «Mi cuenta» (equipo y portal). El dueño puede exigirlo a todo el equipo en Configuración → Seguridad (`organizations.require_member_mfa`, apagado por defecto); a los clientes nunca se les exige. Con la opción encendida, quien no lo tenga lo configura al ingresar antes de recibir sesión, y las sesiones abiertas sin él se cierran al renovarse | Aprobada |
| D104 | **Ingreso en dos pasos:** la contraseña correcta da un reto de 10 minutos (`auth_tokens`, `mfa_challenge`) y la sesión sale solo con el código. Los códigos equivocados cuentan para el bloqueo de la cuenta igual que las contraseñas. Se avisa por correo al activarlo, al desactivarlo, al usar un código de recuperación y al pedir códigos nuevos. Aceptar una invitación con el segundo factor activo no abre sesión: se ingresa normalmente | Aprobada |
| D105 | **Desactivar y perder el teléfono:** desactivarlo pide la contraseña y un código, y no se puede mientras la organización lo exija. Si se pierden el teléfono y los códigos, soporte de la plataforma lo quita a mano después de verificar la identidad; por ahora el dueño no lo puede reiniciar desde la app | Aprobada |
| D106 | **Chat sin WebSocket por ahora:** la pantalla abierta pregunta por mensajes nuevos cada 5 s (solo con la pestaña visible), la bandeja cada 30 s y el contador del menú cada 60 s. Alcanza para un chat de consulta, corre detrás de cualquier proxy y no necesita otro proceso. Si hace falta tiempo real se agrega WebSocket o SSE después, con las mismas rutas para leer | Propuesta |
| D107 | **Un chat por cliente con su equipo:** se crea solo con el primer mensaje. Escriben el cliente y quien lo atiende; el permiso nuevo `messages.manage` lo tienen dueño, nutricionista y entrenador, no la asistente. Quien tiene `clients.all` puede leer y contestar cualquier chat, pero el contador y la marca «Nuevo» son solo de sus clientes (titular o equipo de cuidado). No se le escribe a un cliente sin acceso al portal ni a uno archivado | Propuesta |
| D108 | **Solo texto, sin editar ni borrar:** hasta 4 000 caracteres por mensaje; adjuntos, edición y borrado quedan para después (las columnas ya existen). Un mensaje enviado queda en el expediente; si hay que corregir algo, se escribe otro | Propuesta |
| D109 | **Leído y avisos:** cada persona guarda hasta dónde leyó (`conversation_participants.last_read_at`, se crea al abrir o escribir). El otro lado ve «Visto» cuando alguien de él leyó. Se avisa solo el primer mensaje sin leer (el resto espera a que lo lea), con título y sin el texto del mensaje, para que no salga en la pantalla bloqueada. La pantalla del chat recuerda que no es para emergencias | Propuesta |
| D110 | **Registro y datos del titular:** abrir el chat de un cliente desde el equipo queda en la bitácora (`read`, `messages`), y los mensajes van en la exportación de datos del cliente. `conversations.last_message_by` se agrega al diseño para saber quién escribió último sin leer `messages` | Propuesta |
| D111 | **Límites del plan:** el chat no revisa todavía la característica `chat` del plan; las características por plan se encienden juntas cuando exista el cobro (fase 3) | Propuesta |
| D112 | **Fotos solo con consentimiento:** ver y subir fotos exige el consentimiento vigente de tipo `progress_photos`. Sin él, el equipo no ve ninguna, tampoco las anteriores. El cliente siempre ve las suyas en «Mis fotos», pero sin consentimiento no sube nuevas. Permisos nuevos `photos.read` y `photos.manage` para dueño, nutricionista y entrenador; la asistente no los tiene | Propuesta |
| D113 | **Privacidad del archivo:** la web endereza la foto, la achica a 1600 px de lado y la vuelve a guardar en JPEG; la API además quita EXIF, XMP y comentarios (ubicación GPS, modelo del teléfono) de JPEG, PNG y WEBP sin volver a comprimir. Hasta 8 MB. Las fotos se sirven con `Cache-Control: no-store` y abrir las fotos de un cliente queda en la bitácora (una vez por apertura, no por foto) | Propuesta |
| D114 | **Retirar no borra:** quitar una foto la oculta y el archivo se conserva con el expediente; el cliente solo quita las que subió él. Borrarlas del todo es una solicitud de supresión que se atiende a mano (D101). Las fotos van en la exportación del titular, en la carpeta `fotos/` | Propuesta |
| D115 | **Lo que queda para después:** miniaturas hechas en el servidor (la cuadrícula carga las fotos de 1600 px con carga diferida), avisar al equipo cuando el cliente sube fotos y guías de pose con silueta. Poses: de frente, de lado, de espalda y otra; la fecha puede ir hasta 10 años atrás y no puede ser futura | Propuesta |
| D116 | **InBody entra solo revisado:** subir el PDF de la hoja de resultados o el CSV de LookinBody guarda el archivo y lo que leyó el lector (`device_reports.extracted`, estado «por revisar»). Nada llega a `measurement_sessions` hasta que el profesional compara los valores con el reporte, corrige y confirma; confirmar crea una toma de medidas con `source = 'device_report'`, y el IMC, la masa grasa y el resto se calculan como en una medición a mano. Descartar deja el registro sin medidas. Permisos de mediciones (`measurements.read` y `measurements.write`), sin permiso nuevo | Propuesta |
| D117 | **Cómo se lee:** el PDF se abre en la API con pdfjs (sin scripts ni fuentes del sistema, 4 páginas y 10 s como máximo) y el lector busca etiquetas en español e inglés (peso, masa músculo esquelética, PGC, agua corporal total, nivel de grasa visceral, tasa metabólica basal, puntaje InBody); las libras se pasan a kilos. Un valor fuera del rango del catálogo no se propone y queda como aviso. Un PDF escaneado no trae texto: se guarda igual y el profesional anota los valores mirándolo. Medidas nuevas del catálogo: agua corporal total (L), metabolismo basal del equipo y puntaje InBody; la masa muscular esquelética va en «Masa muscular (equipo)». La lectura es en el momento de subir (una hoja tarda milisegundos), no en el trabajador | Propuesta |
| D118 | **Un archivo, una persona:** un CSV de LookinBody con más de una medición se rechaza sin guardarlo, porque puede traer datos de otros clientes del equipo. El PDF y el CSV aceptados se guardan con el expediente (`files.purpose = 'device_report'`, sin caché en el navegador) y van en la exportación de datos del titular en `equipos/` | Propuesta |
| D119 | **Falta probarlo con reportes reales:** el lector se hizo con hojas armadas a partir del formato público de InBody, no con un PDF real. Hace falta un reporte de muestra sin datos personales (o con los datos tapados) de cada modelo que usen los clientes para ajustar las etiquetas | Propuesta |
| D120 | **Sitio público en la dirección de la organización:** `clinica.tuapp.com` muestra la página de presentación si la organización la publicó; si no, va directo al ingreso como antes. Una fila por organización (`public_sites`) con titular, texto de presentación (texto simple con párrafos, sin HTML), contacto (correo, teléfono, WhatsApp, dirección), redes (solo enlaces `https://`), secciones (servicios visibles y formulario) y título y descripción para buscadores. El logo y los colores son los de «Marca». Lo edita quien tiene `organization.manage`, en Configuración › Sitio público; para publicar hace falta un titular o el texto. Una organización suspendida, cancelada o con la prueba vencida no muestra su sitio. Por ahora la página se arma en el navegador (la app ya es una sola página); generar HTML estático o prerender para buscadores queda para la entrega de dominios propios | Propuesta |
| D121 | **El formulario de contacto:** nombre, correo o teléfono (uno de los dos), servicio de interés (solo los visibles) y mensaje de hasta 1000 caracteres. El visitante tiene que marcar que acepta que la organización use sus datos para contactarlo (`consent_contact`). Contra robots: un campo oculto que una persona no llena, 5 envíos por minuto por IP y un mismo correo o teléfono no abre otra solicitud antes de 10 minutos; en esos casos se contesta igual «recibido», sin guardar nada. Sin CAPTCHA por ahora. Cada solicitud nueva avisa (bandeja y push) a las personas con el permiso nuevo `leads.manage`: dueño, nutricionista y asistente | Propuesta |
| D122 | **De interesado a cliente:** en «Interesados» la solicitud pasa de nueva a contactada o descartada; convertirla (pide también `clients.write`) crea el cliente como prospecto con el correo y el teléfono de la solicitud y `clients.source = 'public_site'`, y la solicitud queda ligada a él (`converted_client_id`) y ya no cambia de estado. Esa solicitud va en la exportación de datos del titular (`solicitud_desde_el_sitio`). Que el visitante pida una cita directo desde el sitio (D87) queda para después | Propuesta |
| D123 | **Las solicitudes que no llegan a nada se borran:** son datos de alguien que no es cliente. El trabajador borra una vez al día las descartadas con más de 90 días y las nuevas o contactadas con más de un año. Las convertidas se quedan con el cliente. La bitácora guarda que existió y quién la atendió, pero no el nombre ni el contacto | Propuesta |
| D124 | **IA con proveedor por configuración, apagada por defecto:** la API habla con la IA a través de una interfaz (`AiProvider`) y elige el proveedor con `AI_PROVIDER`: `off` (por defecto, el botón no aparece), `anthropic` (API de Claude, modelo `AI_MODEL`, por defecto `claude-opus-5-5`, con la llave en `ANTHROPIC_API_KEY`) o `memory` (pruebas, no sale a internet). No se creó ninguna cuenta ni llave: activarla en producción espera a que Saul confirme el proveedor, porque los datos del cliente salen a un tercero. Con Claude, si el modelo declina el servidor reintenta con su modelo de respaldo (`fallbacks: "default"`). El 18 dic Saul dijo que no quiere la IA con Claude: queda apagada hasta que elija otro proveedor | Propuesta |
| D125 | **Lo mínimo de datos:** el resumen de avance manda solo las mediciones al inicio y al final del período, el cumplimiento por semana y las respuestas del cuestionario (primera, última y promedio), más la edad en años y el sexo. No van el nombre, la cédula, el contacto, identificadores ni fechas de calendario (pasan a «día N del período»); tampoco condiciones, medicamentos ni notas. Cada parte va solo si quien pide tiene permiso de leerla. `ai_requests` registra cada pedido (proveedor, modelo, tokens, costo estimado, tiempo y resultado) sin el contenido | Propuesta |
| D126 | **Consentimiento y permiso:** pedir un borrador exige el consentimiento vigente `ai_processing` del cliente; sin él responde 409 y el intento queda en `ai_requests` como `blocked_no_consent`. El permiso nuevo `ai.use` lo tienen dueño, nutricionista y entrenador; la asistente no. Los intentos bloqueados y las fallas se guardan en su propia transacción para que no se pierdan cuando la petición responde con error | Propuesta |
| D127 | **Siempre borrador:** el resultado queda en `ai_summaries` como borrador con el aviso «no es un diagnóstico». El profesional lo corrige (se guarda también el texto original que devolvió la IA), lo marca como revisado o lo descarta; corregir uno revisado lo vuelve borrador. Nada se borra. Por ahora el cliente no ve los borradores en el portal; van en su exportación de datos (`borradores_de_ia`). Las instrucciones piden no diagnosticar, no recomendar medicamentos ni suplementos y no poner metas nuevas | Propuesta |
| D128 | **Tope de pedidos al mes:** `ai_requests_month` del plan (20 en la prueba gratis); si el plan no lo fija, `AI_MONTHLY_LIMIT` (50). Cuentan los pedidos que llegaron al proveedor (bien, con error o declinados), no los bloqueados; el contador vive en `organization_usage` y vuelve a cero cada mes. Además, 3 pedidos por minuto desde una misma dirección. El costo se estima con `AI_PRICE_INPUT_PER_MTOK` y `AI_PRICE_OUTPUT_PER_MTOK`. La espera de la IA (hasta 90 s) ocupa la conexión de la petición; con el tope y el límite por minuto se acepta por ahora | Propuesta |
| D129 | **Facturas y pagos:** cada período de la suscripción tiene una factura (`invoices`, número `SN-AAAA-000001` de un consecutivo de la plataforma) con el plan que cobra. El dueño elige un plan y se emite la primera; el trabajador emite las siguientes. Un pago (`payments`) lo reporta el dueño (SINPE Móvil o transferencia, con la referencia, la fecha y el monto) y el proveedor lo confirma o lo rechaza con un motivo; la pasarela, cuando exista, lo dejará confirmado. La suscripción toma el plan, el precio y el período de la factura solo cuando queda pagada. Las tablas de cobro las escribe solo `sn_system`; el dueño puede insertar un pago con las columnas del reporte y nada más. La factura electrónica de Hacienda no está incluida (`external_ref` queda para eso) | Retirada (D139) |
| D130 | **Precios de ejemplo en colones (IVA incluido):** Individual ₡14 900, Equipo ₡34 900 y Clínica ₡69 900 al mes, con los límites de profesionales, clientes activos, archivos y pedidos de IA de cada plan en `db/seeds/0001_plataforma.sql`. Son valores para probar; los define Saul | Retirada (D139) |
| D131 | **Cambio de plan:** si la suscripción está activa, el cambio espera a la próxima mensualidad (`subscriptions.next_plan_id`) y la factura de renovación ya emitida y sin pagos se anula y se emite de nuevo con el plan nuevo. Si está en prueba, morosa o suspendida, la factura sin pagar se anula y la nueva conserva el período y la fecha de vencimiento de la anterior (cambiar de plan no da más días). No se baja a un plan en el que no caben los profesionales o clientes activos de hoy (409), ni se cambia con un pago por confirmar | Retirada (D139) |
| D132 | **Acceso cuando se detiene:** al terminar la prueba sin pagar, o con la organización suspendida por falta de pago, el dueño puede entrar pero solo ve «Plan y pagos» (`organization.restricted` en la sesión, `@AllowRestricted` en las rutas de cobro); el resto del equipo y los clientes no entran. Una suspensión manual del proveedor por otro motivo sigue cerrando la entrada a todos. En una instalación propia (opción B) no hay cobro: las rutas responden 404 y el permiso `billing.manage` no aparece en la sesión | Retirada (D139) |
| D133 | **Pasarela por configuración:** la API cobra a través de una interfaz (`PaymentGateway`) que se elige con `BILLING_GATEWAY`. Hoy solo existe `manual`: la pantalla muestra los datos para pagar (`BILLING_SINPE_PHONE`, `BILLING_SINPE_NAME`, `BILLING_BANK_DETAILS`), el dueño reporta el pago, se avisa por correo a `BILLING_NOTIFY_EMAIL` y el proveedor lo revisa con `pnpm --filter @sn/api billing` (`pagos`, `confirmar`, `rechazar`, `extender-prueba`). No se contrató ninguna pasarela ni se creó ninguna cuenta: el 18 dic Saul eligió seguir con SINPE o transferencia confirmados a mano, sin pasarela de tarjetas | Retirada (D139) |
| D134 | **Ciclo de cobro cada hora** (cola `cada-hora` del trabajador, de a 200 filas con `SKIP LOCKED`): avisa al dueño 3 días antes de que termine la prueba y cuando termina; emite la factura de renovación 7 días antes del fin del período, con vencimiento el primer día del período nuevo; al vencer, la organización pasa a morosa (`past_due`) pero sigue entrando, con un aviso arriba; a los `BILLING_GRACE_DAYS` días (10) sin pagar se suspende con el motivo `non_payment`. Al confirmar el pago vuelve a activa. Los avisos de cobro (llave `billing:`) se envían aunque la organización esté detenida; los demás no | Retirada (D139) |
| D135 | **Dominios propios a futuro:** el 18 dic Saul los dejó para más adelante. Cada organización sigue en su subdominio (`clinica.tuapp.com`); `organization_domains` sigue solo en `db/schema.sql`, sin migración, y `app.resolve_organization` de la migración 0001 solo reconoce el subdominio. El HTML estático del sitio público para buscadores (D120) espera a esa entrega | Aprobada |
| D136 | **Diseño «Hoja y mango»:** el 18 dic Saul aprobó la propuesta del lienzo de diseño y se aplica por partes, un PR por parte, sin cambiar la lógica: (1) colores, letras, botones y tarjetas en `apps/web/src/index.css`; (2) el panel pasa de pestañas arriba a un menú lateral agrupado (Día a día, Biblioteca, Clínica); (3) el portal usa una barra abajo con cinco destinos y «Mi día»; (4) ajustes de las pantallas clave. Todo el texto cumple el contraste AA (verde con blanco 6,4:1; texto con fondo 15,6:1; gris 5,8:1). La fuente de la marca reemplaza las dos del tema, y el menú lateral toma el color de la marca oscurecido (`color-mix`) para que el texto blanco siempre se lea | Reemplazada por D138 |
| D137 | **Tema fijo para todas las organizaciones:** el 18 dic Saul pidió quitar la opción de configurar colores, porque los colores propios de una organización tapaban el diseño. La marca queda en el nombre visible y el logo; Configuración › Marca ya no tiene colores ni fuente. La migración 0020 quita `primary_color`, `secondary_color`, `accent_color` y `font_family` de `organization_branding`, y la API ignora esos campos si llegan. El tema vive en `apps/web/src/index.css` | Aprobada |
| D138 | **Diseño «Pulso»:** el 18 dic a Saul no le gustó cómo quedó «Hoja y mango» y pidió un diseño nuevo desde cero, moderno y llamativo para atraer clientes. Violeta (`--primary` #5b3df5) para las acciones; lima (`--accent` #c6f24e, siempre con texto tinta) solo para logros, lo activo del menú y acciones sobre fondo oscuro; coral (`--attention`) para lo que pide atención; tinta (`--ink` #12101f) para el menú lateral, la barra del portal y las tarjetas oscuras. Títulos y números grandes en Bricolage Grotesque, texto en Inter, ambas de Fontsource dentro de la app. Tarjetas de 24 px de radio, controles de 44 px. Contraste AA en todo el texto: blanco sobre violeta 6,1:1, tinta sobre lima 14,5:1, gris sobre fondo 5,9:1. Se aplica por partes, un PR por parte, sin cambiar la lógica: base del tema, panel, portal y sitio público | Aprobada |
| D139 | **Sin prueba gratis ni cobro dentro del sistema:** el 18 dic Saul aclaró que la prueba de 15 días y la elección de planes no van en el sistema: él consigue cada clínica y se la monta, y los planes se mostrarán más adelante en su propia página de negocio. Una organización nueva queda activa, sin fecha de fin de prueba y sin suscripción; sin plan, `app.plan_limit` no pone topes de profesionales, clientes ni archivos (la IA sigue con `AI_MONTHLY_LIMIT`). Se quitaron el aviso de días de prueba, «Configuración › Plan y pagos», el acceso restringido del dueño (D132), el permiso `billing.manage`, el módulo `platform/billing`, la herramienta `billing` y la cola `cada-hora` del trabajador. Solo el proveedor suspende una organización, y la suspensión deja fuera a todos. La migración 0021 pasa a activas las organizaciones en prueba, morosas o suspendidas por falta de pago, cancela las suscripciones vigentes, anula las facturas abiertas y quita el permiso; `plans`, `subscriptions`, `invoices` y `payments` se conservan sin uso. Reemplaza D129 a D134 | Aprobada |
| D140 | **El proveedor monta cada clínica con una herramienta de consola:** `pnpm --filter @sn/api plataforma crear` deja la organización activa, sin prueba ni plan (D139), con sus roles base, y manda a la persona dueña un correo para elegir su contraseña (invitación de 7 días; correrlo de nuevo la reenvía). `listar` muestra cada organización con su estado y cuántos profesionales y clientes activos tiene; `suspender` (con motivo) deja fuera a todos sin borrar nada y `reactivar` la abre de nuevo. Todo queda en la bitácora como acción de la plataforma. No hay panel web del proveedor ni rutas HTTP para esto: lo corre quien tiene acceso al servidor. En instalación independiente (`standalone`) solo deja crear una organización | Propuesta |
| D141 | **Sin registro público:** el 18 dic Saul eligió cerrarlo: cada clínica nueva la monta él con la herramienta del proveedor (D140). Se quitaron la página `/registro`, `POST /api/public/signup` y `GET /api/public/slug-availability`. La dirección de la plataforma (`PLATFORM_WEB_URL`) solo muestra un mensaje: cada clínica entra por su propia dirección y, si no la tiene, la pide a quien le ofreció el sistema. `GET /api/public/platform` responde solo `isPlatformHost`. Se mantiene `POST /auth/verify-email` para los enlaces de confirmación que ya se mandaron. Reemplaza a D24 | Aprobada |

## 12. Pendientes del documento de requerimientos

Siguen abiertos y no bloquean la fase 1: campos exactos del expediente (se resuelve con campos configurables), formatos de InBody a soportar, reglas de facturación y reactivación, permisos detallados por rol (se propone un catálogo inicial en el código), política de conservación de datos y alcance de la IA. También falta el texto de términos y aviso de privacidad (Ley 8968) para mostrarlo en el registro y en las invitaciones.
