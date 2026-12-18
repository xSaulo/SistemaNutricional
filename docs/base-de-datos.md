# Base de datos

Diseño del modelo de datos en PostgreSQL 16+. El esquema completo, ejecutable, está en [`db/schema.sql`](../db/schema.sql) (78 tablas: 40 de fase 1, 25 de fase 2 y 13 de fase 3). La prueba [`db/tests/schema_smoke_test.sql`](../db/tests/schema_smoke_test.sql) verifica el aislamiento entre organizaciones, el portal del cliente y las restricciones.

---

## 1. Convenciones

| Regla | Detalle |
|---|---|
| Nombres | Inglés, `snake_case`, tablas en plural |
| Llaves | UUIDv7 con `app.uuid_v7()`: ordenadas por tiempo (inserciones al final del índice) y sin números adivinables |
| Tablas de organización | Llave primaria `(organization_id, id)` |
| Relaciones | Llaves foráneas compuestas `(organization_id, x_id)`: la base impide relacionar datos de dos organizaciones |
| Catálogos | `organization_id NULL` = dato de la plataforma (alimentos, métricas, ejercicios); con valor = propio de la organización |
| Estados | `text` + `CHECK` (agregar un estado es una migración de una línea) |
| Fechas | `timestamptz` para momentos, `date` para días del cliente (checklist) |
| Unidades | Métricas (kg, cm, ml, kcal) |
| Borrado | Datos clínicos no se borran: se archivan (`archived_at`, `deleted_at`). El borrado real solo pasa por una solicitud de supresión o la política de conservación |
| Auditoría | `created_at`, `updated_at` (disparador) y la bitácora `audit_log` |

## 2. Mapa general

```mermaid
erDiagram
    organizations ||--o{ memberships : "tiene"
    organizations ||--o{ clients : "atiende"
    organizations ||--o| organization_branding : "marca"
    organizations ||--o{ subscriptions : "paga"
    plans ||--o{ subscriptions : ""
    users ||--o{ memberships : "trabaja en"
    users ||--o{ clients : "accede como"
    roles ||--o{ memberships : ""
    roles ||--o{ role_permissions : ""
    clients ||--o{ client_care_team : ""
    memberships ||--o{ client_care_team : ""
    clients ||--o| client_intake : "hábitos y objetivos"
    clients ||--o{ client_conditions : "alergias, enfermedades..."
    clients ||--o{ client_medications : ""
    clients ||--o{ client_consents : ""
    clients ||--o{ consultations : ""
    clients ||--o{ measurement_sessions : ""
    measurement_sessions ||--o{ measurement_values : ""
    metric_definitions ||--o{ measurement_values : ""
    clients ||--o{ meal_plans : ""
    clients ||--o{ checklist_entries : ""
    clients ||--o{ daily_adherence : ""
    clients ||--o{ training_routines : ""
    clients ||--o{ questionnaire_responses : ""
    clients ||--o{ conversations : ""
```

### 2.1 Plan alimenticio

```mermaid
erDiagram
    meal_plans ||--o{ meal_plan_meals : "desayuno, almuerzo..."
    meal_plans ||--o{ meal_plan_supplements : ""
    meal_plan_meals ||--o{ meal_plan_options : "opción 1, opción 2"
    meal_plan_options ||--o{ meal_plan_items : "alimento + cantidad"
    foods ||--o{ meal_plan_items : ""
    foods ||--o{ food_portions : "medidas caseras"
    food_groups ||--o{ foods : "intercambios"
```

### 2.2 Entrenamiento

```mermaid
erDiagram
    training_routines ||--o{ routine_sessions : "día A, día B"
    routine_sessions ||--o{ routine_exercises : ""
    exercises ||--o{ routine_exercises : ""
    exercises ||--o{ exercise_media : "imágenes, video"
    exercises }o--o{ muscle_groups : ""
    routine_sessions ||--o{ workout_logs : "sesión hecha"
    workout_logs ||--o{ workout_log_exercises : "checklist"
```

## 3. Tablas por módulo y fase

### Plataforma (proveedor)
| Tabla | Fase | Para qué |
|---|---|---|
| `plans` | 1 | Planes del alquiler: precio, límites, módulos incluidos |
| `organizations` | 1 | La empresa o profesional que alquila. Estado: prueba, activa, morosa, suspendida, cancelada |
| `organization_branding` | 1 | Logo y colores |
| `organization_usage` | 1 | Contadores para validar límites del plan sin contar filas |
| `organization_sequences` | 1 | Consecutivos por organización (número de expediente) |
| `subscriptions`, `subscription_events` | 1 | Suscripción vigente e historia (prueba, suspensión, reactivación) |
| `platform_staff` | 1 | Administradores del proveedor |
| `organization_domains` | 3 | Dominios propios |
| `invoices`, `payments` | 3 | Cobro de mensualidades (SINPE, transferencia, tarjeta) |

### Identidad y acceso
| Tabla | Fase | Para qué |
|---|---|---|
| `users` | 1 | Cuenta de acceso; una por correo, global |
| `user_sessions`, `auth_tokens` | 1 | Sesiones (con su perfil: miembro del equipo o cliente, `session_kind`) y tokens de un solo uso. Solo el módulo de autenticación |
| `specialties` | 1 | Nutrición, entrenamiento y las que vengan |
| `roles`, `role_permissions` | 1 | Roles por organización y sus permisos |
| `memberships` | 1 | Profesional o asistente dentro de una organización |
| `user_mfa_factors`, `user_mfa_recovery_codes` | 2 | Segundo factor: secreto de la app autenticadora (cifrado) y códigos de recuperación de un solo uso. Solo el módulo de autenticación |

### Expediente del cliente
| Tabla | Fase | Para qué |
|---|---|---|
| `clients` | 1 | Perfil y datos personales; número de expediente |
| `client_care_team` | 1 | Qué profesionales atienden a cada cliente |
| `client_intake` | 1 | Objetivos, hábitos, preferencias, observaciones |
| `client_conditions` | 1 | Alergias alimentarias y a medicamentos, intolerancias, enfermedades, antecedentes personales y familiares, lesiones, cirugías, restricciones |
| `client_medications` | 1 | Medicamentos y suplementos que ya toma |
| `custom_field_definitions` | 1 | Campos configurables por organización |
| `consultations` | 1 | Historial de consultas |
| `client_documents` + `files` | 1 | Documentos adjuntos |
| `consent_documents`, `client_consents` | 1 | Consentimiento informado |

Los alimentos que el cliente no consume (por gusto, religión o ética) van en `client_conditions` con tipo `restriction`, con su código si aplica, para que el plan avise igual que con una alergia.

### Mediciones
| Tabla | Fase | Para qué |
|---|---|---|
| `metric_definitions` | 1 | Catálogo: peso, talla, IMC, % grasa, circunferencias, pliegues, presión, bioquímicos |
| `measurement_sessions` | 1 | Una evaluación en una fecha |
| `measurement_values` | 1 | Un valor por métrica (medido o calculado) |

### Nutrición y cumplimiento
| Tabla | Fase | Para qué |
|---|---|---|
| `food_groups`, `foods`, `food_portions` | 1 | Base de alimentos, intercambios y medidas caseras |
| `meal_plans` → `meal_plan_meals` → `meal_plan_options` → `meal_plan_items` | 1 | Plan alimenticio |
| `meal_plan_supplements` | 1 | Suplementos indicados |
| `checklist_entries` | 1 | Lo que el cliente marca cada día |
| `daily_adherence` | 1 | Resumen diario de adherencia |
| `learning_resources` | 2 | Guías de cómo pesar alimentos y medir porciones; las de la plataforma y las propias de cada organización |

### Entrenamiento (fase 2, migración 0007)
| Tabla | Para qué |
|---|---|
| `muscle_groups` | Catálogo global de grupos musculares |
| `exercises`, `exercise_muscle_groups` | Biblioteca: la de la plataforma (`organization_id` NULL) y la propia de cada organización |
| `exercise_media` | Imágenes (archivo propio) y videos de YouTube de cada ejercicio, por organización |
| `training_routines` → `routine_sessions` → `routine_exercises` | Rutina del cliente o plantilla, con versiones; cada sesión tiene una máscara de días (0 = libre) |
| `workout_logs` → `workout_log_exercises` | Lo que el cliente registró: una fila por sesión y día, con las series hechas en JSON |

### Cuestionario semanal (fase 2, migración 0008)
| Tabla | Para qué |
|---|---|
| `questionnaire_templates` → `questionnaire_questions` | Cuestionario inicial de la plataforma (`organization_id` NULL) y los propios, con versiones (`family_id`) y preguntas con llave estable |
| `client_questionnaire_schedules` | Un horario por cliente: día, hora, cada cuántas semanas, plazo y próximo envío |
| `questionnaire_responses` | Un cuestionario por cliente y semana (`period_start` = lunes de la semana evaluada), con su estado y la revisión |
| `questionnaire_answers` | Una fila por pregunta contestada, con copia de cliente, llave y semana para comparar sin JOIN |

### Recordatorios y avisos (fase 2, migración 0009)
| Tabla | Para qué |
|---|---|
| `push_subscriptions` | Dispositivos de cada persona para Web Push (no son de una organización: la persona los usa en todas). Se registran con `app.register_push_subscription` y se revocan cuando el servicio de push los da por perdidos |
| `notification_preferences` | Por persona, organización y categoría: si quiere push y si quiere correo. Sin fila vale lo de `DEFAULT_NOTIFICATION_PREFERENCES` |
| `reminder_rules` | Recordatorios de cada cliente: los del plan y la rutina vigentes (`source = 'plan'`, con `ref_id`) y los de agua o propios (`manual`). Hora, máscara de días, margen y próxima vez que suenan (`next_fire_at`) |
| `notifications` | Una fila por aviso: es la bandeja de cada persona y la cola de envío (`status = 'queued'`, `scheduled_for`). Particionada por mes |

Además está el esquema `pgboss`, que usa el trabajador para sus colas (lo crea la migración 0009, sin RLS: no guarda datos de las organizaciones).

### Citas (fase 2, migración 0010)
`services`, `membership_availability`, `appointments` (ver 4.7).

### Datos del titular (fase 2, migración 0012)
| Tabla | Para qué |
|---|---|
| `data_export_requests` | Exportaciones de los datos de un cliente: quién la pidió (portal o equipo), el estado en la cola, el archivo ZIP (`files`, uso `export`) y cuándo vence |
| `data_subject_requests` | Solicitudes del cliente sobre sus datos (acceso, rectificación, supresión, portabilidad, retiro del consentimiento), con fecha límite (`due_on`), estado y la respuesta que ve el cliente |

### Fase 3
`progress_photos`, `device_report_formats`, `device_reports`, `conversations`, `conversation_participants`, `messages`, `public_sites`, `leads`, `ai_requests`, `ai_summaries`, `organization_domains`, `invoices`, `payments`.

### Bitácora
`audit_log` (fase 1): cambios y accesos, particionada por mes.

## 4. Decisiones de modelado

### 4.1 Mediciones: una fila por valor, no una columna por medida
Un InBody trae unos 50 valores, cada profesional mide cosas distintas y mañana aparece una medida nueva. Con una columna por medida, cada novedad sería una migración. En su lugar:

- `metric_definitions` es el catálogo (global + propio de cada organización).
- `measurement_values` guarda un valor por métrica, con copia de `client_id` y `measured_at`.
- El índice `(organization_id, client_id, metric_id, measured_at DESC) INCLUDE (value)` responde "evolución del peso de este cliente" y "último valor" leyendo solo el índice (verificado con `EXPLAIN`: *Index Only Scan*).

Los indicadores calculados (IMC, índice cintura-cadera, % de grasa por pliegues, gasto energético basal) se calculan en `packages/shared` con fórmulas versionadas y se guardan como valores con `is_calculated = true` y la fórmula usada. Así un reporte viejo no cambia si mañana se ajusta una fórmula.

El catálogo de la plataforma está en `db/seeds/0002_mediciones.sql`. La API valida cada medida contra su rango (`min_value`, `max_value`), rechaza que se manden indicadores calculados y los calcula ella misma al guardar (decisiones D40 a D44). Como `measurement_values` no tiene columna `id`, la migración 0003 le da su propio disparador de bitácora (D45).

### 4.2 Planes alimenticios: versiones, no ediciones
Un plan publicado no cambia de estructura. Para cambiarlo se crea una versión nueva (`based_on_plan_id`, `version`) y la anterior pasa a `archived`. Así:
- el checklist de días pasados sigue apuntando a las comidas que el cliente tenía ese día;
- el profesional ve el historial completo de planes;
- un índice único parcial garantiza **un solo plan activo por cliente**.

Las plantillas son planes sin cliente (`is_template`); asignar una plantilla es copiarla. Lo mismo aplica a rutinas de entrenamiento.

Los ítems guardan una copia de kcal y macros al momento de guardar, para que el plan no cambie si alguien corrige un alimento del catálogo.

Un borrador o una plantilla se guarda completo: cada guardado reemplaza sus hijos (decisión D51). Publicar archiva el plan vigente y le pone fecha final (D52). Los avisos de alergias se calculan al leer el plan (D53).

La base de alimentos de la plataforma está en `db/seeds/0003_alimentos.sql` (USDA y los grupos de intercambio de la ADA) y `db/seeds/0004_alimentos_inciensa.sql` (alimentos costarricenses de INCIENSA), D47 y D62. La tabla de INCAP se carga en cada instalación con `pnpm db:import:foods --fuente incap archivo.csv`; las columnas del CSV están en `apps/api/src/database/food-import.ts`. Cada alimento de la plataforma se identifica por `(source, source_ref)`, con índice único. Cada organización puede ajustar el aporte de cada intercambio (D48) y crear sus alimentos; los de la plataforma se copian, no se editan (D49).

### 4.3 Checklist: solo se guarda lo marcado
No se crean filas "pendientes" cada noche para cada cliente (serían millones de filas inútiles). `checklist_entries` guarda solo lo que el cliente marca; lo pendiente es "lo del plan vigente menos lo marcado". Un índice único parcial impide marcar dos veces la misma comida el mismo día; el agua admite varios registros por día.

`daily_adherence` tiene una fila por cliente por día con lo planificado y lo cumplido. Se actualiza en cada marca y un trabajo nocturno cierra el día. Los reportes y tendencias leen de aquí: un año de un cliente son 365 filas.

Cómo quedó en la entrega 6 (decisiones D57 a D61):
- El plan de cada día es el publicado que lo cubre: empezó ese día o antes, no había terminado (`valid_to`) y no se había archivado antes de ese día. Si dos se traslapan, manda el publicado más reciente. Por eso al publicar una versión nueva, ayer sigue con el plan anterior y hoy con el nuevo.
- Cada marca (y cada registro de agua) vuelve a leer las marcas del día, una sola partición por el índice `(organization_id, client_id, entry_date)`, y reescribe la fila de `daily_adherence` con la nota del día y la fórmula usada (`score_formula`, columna de la migración 0005).
- Todavía no hay trabajo nocturno (no existe el trabajador de fondo). Los días con plan en que el cliente no marcó nada no tienen fila: la consulta de adherencia los completa con lo planificado y nada cumplido, a partir de los pocos planes del cliente (D58).
- `checklist_entries` tiene además una partición por defecto (migración 0005) y la API crea los meses que vienen al arrancar y cada 12 horas (D57).

### 4.4 Campos configurables
Los campos que todos usan son columnas con tipo e índice. Lo que cada profesional agrega se define en `custom_field_definitions` y se guarda en `custom_fields` (JSONB) de la entidad. La API valida tipo, obligatoriedad y opciones con la definición. Si algún día hay que filtrar por un campo propio, se agrega un índice de expresión para esa organización.

### 4.5 Cuestionarios versionados
Editar una plantilla publicada crea una versión nueva (borrador que se publica). Todas las versiones comparten `family_id`, con a lo sumo una publicada y un borrador por familia (índices únicos parciales). Cada pregunta tiene una `key` estable (`energy`, `sleep_quality`), y `questionnaire_answers` guarda copia de cliente, `key` y semana, así se puede graficar la energía semana a semana aunque la plantilla haya cambiado. Hay un cuestionario por cliente y semana sin importar la versión (decisiones D70 a D76).

### 4.6 Recordatorios y avisos
Un recordatorio no se guarda por cada día: se guarda la regla y su próxima hora (`next_fire_at`, en UTC calculado con la zona de la organización). Cada minuto el trabajador toma las que tocan, revisa si el cliente ya marcó lo de ese momento (si ya lo marcó, no avisa), crea el aviso con una llave por regla y día, y corre la regla a la próxima hora. Así un año de recordatorios de un cliente son unas pocas filas en `reminder_rules` más los avisos que sí salieron.

Los avisos viven en `notifications`: una fila por aviso, con el canal por el que salió (push, correo o solo bandeja). Al crearlo queda en cola; el envío lo reserva moviendo `scheduled_for` unos minutos, así si el trabajador se cae, otro lo retoma (decisiones D77 a D83).

### 4.7 Citas
`services` dice cuánto dura cada cita; `membership_availability` guarda el horario de atención de cada profesional por día de la semana (horas en la zona de la organización); `appointments` guarda las citas. Los espacios libres no se guardan: se calculan con el horario y las citas ocupadas del rango. Dos citas confirmadas del mismo profesional no pueden traslaparse (restricción `appointments_no_overlap`). El cliente pide desde el portal y ve los espacios ocupados con `app.professional_busy()`, que no devuelve datos de otros clientes. El recordatorio de 24 horas se marca en `reminded_at` (decisiones D87 a D93).

### 4.8 Guías para el cliente
`learning_resources` es un catálogo: las guías de la plataforma (`organization_id` NULL, con `code` estable para la semilla) las ven todas las organizaciones y no se editan; cada organización escribe las suyas o copia una de la plataforma (`based_on_id`), y la copia la reemplaza en su portal. El texto se guarda con formato sencillo en `body_md` y se revisa al guardar con `parseGuide` (decisiones D94 a D97).

### 4.9 Datos del titular
La exportación de un cliente no se arma en la petición: se guarda una fila `pending` y el trabajador la toma (`FOR UPDATE SKIP LOCKED`, de todas las organizaciones), pide a cada módulo su parte con `exportData()` y guarda un ZIP con `datos.json`, los documentos del expediente y un `LEEME.txt`. El archivo vence a los 7 días y el trabajador lo retira. Las solicitudes llevan su fecha límite calculada en días hábiles al recibirlas, así la lista de abiertas se ordena por `due_on` con un índice parcial. La supresión todavía no borra nada sola: el equipo la atiende y anota qué hizo (decisiones D98 a D101).

### 4.10 Segundo factor
Es de la cuenta, no de una organización: las dos tablas solo las usa `sn_system`. El secreto TOTP se guarda cifrado con la misma llave de columnas que la cédula, y `last_used_step` impide usar dos veces el mismo código. Los códigos de recuperación se guardan solo como hash. El ingreso con segundo factor usa un `auth_tokens` de propósito `mfa_challenge` que dura 10 minutos. `organizations.require_member_mfa` lo exige al equipo; los clientes nunca están obligados (decisiones D102 a D105).

### 4.11 Alergias que el sistema entiende
`client_conditions.code` (por ejemplo `gluten`, `lactose`, `peanut`) y `foods.allergen_codes` usan los mismos códigos, del catálogo `ALLERGENS` de `packages/shared`. Al agregar un alimento al plan, la API avisa si choca con una alergia o intolerancia activa. La IA (fase 3) usa la misma información.

### 4.12 Archivos
La base solo guarda metadatos (`files`) y solo `FilesService` los toca. Por ahora el archivo pasa por la API (decisión D34) y se guarda con la llave `org/{org}/{uso}/{id}`; más adelante puede subir directo al almacenamiento con una URL firmada de pocos minutos. Un archivo `pending` que nunca se confirma se borra en la limpieza diaria. Videos alojados quedan contemplados en `exercise_media.file_id`; se empieza con enlaces.

## 5. Seguridad a nivel de fila (RLS)

Cada transacción de la API fija el contexto:

```sql
SELECT set_config('app.org_id',    :org,    true),
       set_config('app.user_id',   :user,   true),
       set_config('app.client_id', :client, true);  -- vacío si no es un cliente
```

| Política | Tablas | Regla |
|---|---|---|
| `tenant_isolation` | Todas las de organización | `organization_id = app.current_org_id()` al leer y al escribir |
| `client_scope` (restrictiva) | Las que tienen `client_id` | Si navega un cliente, solo sus filas |
| `catalog_read` / `catalog_write` | Catálogos | Lee lo global y lo propio; escribe solo lo propio |
| `users_visible` | `users` | Uno mismo y las personas de la organización actual |
| `own_rows` (restrictiva) | `notifications`, `notification_preferences` | Dentro de la organización, cada quien ve solo lo suyo. Se puede dejar un aviso a otra persona, pero no leerlo ni cambiarlo |
| `own_devices` | `push_subscriptions` | Solo los dispositivos propios |

Sin contexto no se ve nada (falla cerrado). La función `app.current_org_id()` se usa como `(SELECT app.current_org_id())` para que Postgres la evalúe una vez por consulta y use los índices.

Las tablas hijas sin `client_id` (comidas de un plan, ejercicios de una sesión) se leen siempre a través del padre, que sí tiene la política del cliente.

Lo verificado en la prueba del esquema: sin contexto se ven 0 clientes; una organización ve solo los suyos; insertar en otra organización falla; el cliente ve solo su expediente; `sn_app` no puede leer `password_hash` ni borrar la bitácora; dos citas confirmadas que se traslapan para el mismo profesional se rechazan.

## 6. Particiones

| Tabla | Partición | Por qué |
|---|---|---|
| `checklist_entries` | Mensual por `entry_date` | La tabla que más crece |
| `audit_log` | Mensual por `occurred_at` | Crece con cada acción; se conserva por años |
| `messages` | Mensual por `created_at` | Chat |
| `notifications` | Mensual por `created_at` | Se conservan 12 meses |

`app.ensure_monthly_partitions()` crea el mes actual y los tres siguientes. La llaman la API y el trabajador al arrancar, y el trabajador una vez al día (D57). `checklist_entries`, `notifications` y `messages` tienen además una partición por defecto, para que nunca falle una escritura con fecha sin partición. Archivar o borrar un mes viejo es desconectar la partición: instantáneo y sin bloquear la tabla.

No se particionan, porque con sus índices no lo necesitan a la escala prevista: `daily_adherence`, `measurement_values`, `workout_logs`, `questionnaire_answers`. Se revisan al pasar de 50 millones de filas.

## 7. Volumen estimado

Supuesto para dimensionar: **200 organizaciones, 20 000 clientes activos**.

| Tabla | Filas por año | Notas |
|---|---|---|
| `checklist_entries` | ~70 millones | ~10 marcas por cliente por día; ~6 M por partición mensual |
| `daily_adherence` | ~7 millones | 1 por cliente por día |
| `audit_log` | ~20–40 millones | Depende de cuánta lectura se registre |
| `measurement_values` | ~10 millones | ~30 valores por evaluación, ~2 evaluaciones al mes |
| `notifications` | ~30 millones | Se purgan a los 12 meses |
| `messages` | ~5 millones | |

Postgres maneja estas cifras con holgura en un servidor modesto si cada consulta usa su índice, que es lo que garantizan las reglas de la sección 8.

## 8. Consultas principales y su índice

| Pantalla o proceso | Consulta | Índice |
|---|---|---|
| Lista de clientes, página por página | `(apellidos, nombre, id) > cursor` en orden `es-x-icu` | `clients_list_idx` |
| Buscar cliente por nombre, número o correo (sin tildes) | `search_text LIKE '%jose perez%'` | `clients_search_idx` sin RLS; con RLS recorre `clients_list_idx` de la organización (decisión D29) |
| Lista de "mis clientes" | por profesional | `client_care_team_member_idx` |
| Consultas de un cliente, página por página | `(occurred_at, id) < cursor`, de la más reciente | `consultations_client_idx` (0,4 ms con 120 000 consultas) |
| Documentos de un cliente | cliente, sin retirados | `client_documents_client_idx` (parcial) |
| Consentimientos vigentes de un cliente | cliente, tipo y fecha | `client_consents_current_idx` |
| Mediciones de un cliente, página por página | `(measured_at, id) < cursor`, de la más reciente | `measurement_sessions_client_idx` (0,2 ms con 120 000 sesiones) |
| Valores de esas sesiones | `session_id = ANY(...)`, una consulta por página | llave primaria de `measurement_values` (1,3 ms para 10 sesiones) |
| Gráfico de una medida de un cliente | por cliente y métrica, hasta 500 puntos | `measurement_values_series_idx` (solo índice, 0,3 ms con 1,4 millones de valores) |
| Último valor de cada medida y última talla | una búsqueda por métrica (`LATERAL ... LIMIT 1`) | `measurement_values_series_idx` (0,2 ms para 34 métricas) |
| Lista de alimentos, página por página | base de la plataforma y propios por separado, `(search_text, id) > cursor` | `foods_list_platform_idx` y `foods_list_org_idx` (0,1 ms y 1,8 ms con 102 000 alimentos; D55) |
| Buscar alimento sin tildes | `search_text LIKE '%pollo%'` en cada parte | los mismos índices parciales (0,5 ms y 0,7 ms) |
| Medidas caseras de una página de alimentos | `food_id = ANY(...)`, una consulta | `food_portions_food_idx` |
| Carga de una tabla de alimentos (actualizar y agregar) | `source = $1 AND source_ref = ...`, por lotes | `foods_platform_source_uq` (33 ms al actualizar y 3 ms al agregar 2 600 alimentos con 200 000 propios de organizaciones; D62) |
| Planes de un cliente | cliente, del más reciente | `meal_plans_client_idx` (0,08 ms con 20 000 planes) |
| Contenido de un plan | tiempos del plan, luego opciones y líneas de todos sus tiempos con `ANY(...)`: cuatro consultas por plan | `meal_plan_meals_plan_idx`, `meal_plan_options_meal_idx`, `meal_plan_items_option_idx` (1 ms para 36 líneas con 720 000 líneas en total) |
| ¿La medida casera se usa en un plan? | `food_portion_id = $1 LIMIT 1` | `meal_plan_items_portion_idx` (parcial, migración 0004; 0,03 ms) |
| Plan vigente del cliente | `status = 'active'` | `meal_plans_one_active_uq` (0,03 ms) |
| Checklist de un día | cliente y fecha | `checklist_entries_client_day_idx`, solo la partición del mes (0,46 ms con 1,8 millones de marcas) |
| Marcar o corregir una comida | `INSERT … ON CONFLICT` | `checklist_entries_once_uq` como árbitro (1,3 ms) |
| Quitar un registro de agua | cliente, fecha e id | `checklist_entries_client_day_idx` (0,03 ms) |
| Resumen del día al marcar | `INSERT … ON CONFLICT` | llave primaria de `daily_adherence` (1,4 ms) |
| Adherencia de 90 días | cliente y rango de días | llave primaria de `daily_adherence` (4,9 ms en frío con 9,1 millones de filas) |
| Planes que cubren un rango de días | cliente | `meal_plans_client_idx` (0,08 ms) |
| Tendencia de adherencia 90 días | cliente y rango de días | llave primaria de `daily_adherence` |
| Cuestionarios de un cliente, página por página | `(period_start, id) < cursor` | `questionnaire_responses_client_idx` (0,05 ms con 520 000 cuestionarios) |
| Comparar las últimas semanas | cliente y `period_start >= …`, luego sus respuestas con `ANY(...)` | `questionnaire_responses_client_idx` y llave primaria de `questionnaire_answers` (0,02 ms y 0,1 ms con 3,5 millones de respuestas) |
| Gráfico de una pregunta en el tiempo | cliente, pregunta y semana | `questionnaire_answers_series_idx` |
| Reporte de avance: inicio y final de cada medida | por métrica, `LATERAL ... LIMIT 1` antes del rango y al principio y final del rango | `measurement_values_series_idx`, solo índice (2,3 ms para 5 métricas con 1 millón de valores) |
| Reporte de avance: gráfico y número de mediciones del rango | cliente, métrica y fecha; sesiones del rango | `measurement_values_series_idx` y `measurement_sessions_client_idx` (3,3 ms y 1,7 ms) |
| Resumen de clientes: cumplimiento del período | `client_id = ANY(...)` y rango de días, agrupado por cliente | llave primaria de `daily_adherence` (7,7 ms para 25 clientes y 30 días con 730 000 filas) |
| Resumen de clientes: última medición y peso | por cliente, `LATERAL ... LIMIT 1` | `measurement_sessions_client_idx` y `measurement_values_series_idx` (5,4 ms para 25 clientes) |
| Resumen de clientes: último cuestionario | por cliente, `LATERAL ... LIMIT 1` | `questionnaire_responses_client_idx` (1,2 ms para 25 clientes con 208 000 cuestionarios) |
| Cuestionarios por revisar | contestados sin revisar, `(submitted_at, id) < cursor`, del alcance del usuario | `questionnaire_responses_to_review_idx` (parcial; 0,2 ms para el dueño y 1,2 ms para un profesional con 20 de 200 clientes) |
| Marcar vencidos al abrir | pendientes con `due_at <= now()` del cliente | `questionnaire_responses_due_idx` (parcial, solo pendientes) |
| Recordatorios que vencen ahora | `next_fire_at <= now()`, de a 200 con `SKIP LOCKED` | `reminder_rules_due_idx` (parcial, solo activos; 7 ms con 300 000 reglas) |
| Avisos en cola | `status = 'queued' AND scheduled_for <= now()`, de a 100 con `SKIP LOCKED` | `notifications_queue_idx` (parcial; 8 ms reservando 100 de 1 millón de avisos) |
| Bandeja de una persona, página por página | persona y `(created_at, id) < cursor` | `notifications_inbox_idx` (0,5 ms) |
| Avisos sin leer | persona y `read_at IS NULL` | `notifications_unread_idx` (parcial, 0,07 ms) |
| ¿Ya se avisó esto? | `dedupe_key` | `notifications_dedupe_idx` |
| Cuestionarios que toca enviar | `is_active AND next_send_at <= now()` | `client_questionnaire_schedules_due_idx` (parcial) |
| Historial de un cliente en la bitácora | cliente y fecha | `audit_log_client_idx` |
| Conversación (últimos mensajes, anteriores y nuevos) | conversación y `(created_at, id)` con cursor | `messages_conversation_idx` (0,3 ms con 900 000 mensajes y 300 por chat) |
| Fotos de un cliente, de la más reciente, página por página | cliente, `deleted_at IS NULL` y `(taken_on, id) < cursor` | `progress_photos_client_idx` (parcial; 0,04 ms con 500 000 fotos) |
| Reportes de InBody de un cliente, del más reciente, página por página | cliente y `(created_at, id) < cursor` | `device_reports_client_idx` (0,07 ms con 300 000 reportes de un mismo cliente) |
| Interesados por estado, del más reciente, página por página | estado y `(created_at, id) < cursor` | `leads_status_idx` (0,06 ms con 200 000 solicitudes de una organización) |
| Todos los interesados | `(created_at, id) < cursor` | `leads_created_idx` (0,03 ms) |
| ¿Ya dejó sus datos hace menos de 10 minutos? | organización, `created_at` y correo o teléfono | `leads_created_idx` (0,05 ms) |
| Borradores de IA de un cliente, del más reciente, página por página | cliente, sin descartados y `(created_at, id) < cursor` | `ai_summaries_client_idx` (0,06 ms con 300 000 borradores) |
| Pedidos a la IA usados este mes y tope del plan | organización | llave de `organization_usage` y de `subscriptions` (`app.ai_requests_used`, `app.plan_limit`); no cuenta filas de `ai_requests` |
| Limpieza diaria de solicitudes viejas | descartadas de más de 90 días o abiertas de más de un año, de a 1000 | recorre la tabla (20 ms con 200 000); la propia limpieza la mantiene chica |
| Chats de la organización, del más reciente | `last_message_at` y cursor | `conversations_recent_idx` (parcial; con pocos miles de chats lee la tabla y ordena, 0,7 ms con 3 000) |
| Agenda de la semana de un profesional | profesional y `starts_at` del rango, sin canceladas | `appointments_member_idx` (0,2 ms con 593 000 citas) |
| Solicitudes por confirmar | profesionales que maneja el usuario, `status = 'requested'` y futuras | `appointments_member_idx` (5,8 ms con un año de citas futuras por profesional) |
| Citas de un cliente: próximas | cliente, abiertas y futuras | `appointments_client_idx` (0,7 ms) |
| Citas de un cliente: anteriores, página por página | `(starts_at, id) < cursor`, de la más reciente | `appointments_client_idx` (3 ms con 3 000 citas de un cliente; con menos datos usa el índice en orden, 0,1 ms) |
| Espacios ocupados de un profesional (portal) | `app.professional_busy()`, 2 semanas | `appointments_member_idx` (0,3 ms) |
| Guías que ve una organización (equipo y portal) | las de la plataforma publicadas y las propias, en un solo viaje | `learning_resources_platform_code_uq` y `learning_resources_org_idx` (0,1 ms) |
| Solicitudes de datos abiertas, por fecha límite | `(due_on, id) > cursor`, solo abiertas | `data_subject_requests_open_idx` (parcial) |
| Cola de exportaciones del trabajador | pendientes o a medias, la más vieja, `SKIP LOCKED` | `data_export_requests_queue_idx` (parcial) |
| Citas que necesitan recordatorio | confirmadas sin `reminded_at` en las próximas 24 horas, de a 200 con `SKIP LOCKED` | `appointments_remind_idx` (parcial; 0,2 ms) |
| «Plan y pagos»: facturas recientes | organización, `(period_start, id)` de la más reciente, 12 | `invoices_org_idx`, solo índice (0,1 ms con 121 000 facturas) |
| «Plan y pagos»: pagos de esas facturas | `invoice_id IN (...)`, una consulta | `payments_invoice_idx` (0,3 ms) |
| Facturas de renovación que tocan | suscripciones activas con el período terminando en 7 días, de a 200 con `SKIP LOCKED`, y por cada una si ya tiene factura de ese período | `subscriptions_due_idx` y `invoices_one_per_period_uq` en una subconsulta escalar (3 ms con 5 000 suscripciones y 121 000 facturas; con `NOT EXISTS` el planificador leía la tabla entera, 26 ms y creciendo) |
| Facturas que vencen | abiertas con `due_date` pasada, de a 200 con `SKIP LOCKED` | `invoices_due_idx` (parcial, solo abiertas y vencidas; 0,07 ms) |
| Suspender por falta de pago | vencidas hace más de los días de gracia, de suscripciones morosas | `subscriptions_due_idx` y llave de `invoices` (3,2 ms con 100 morosas) |
| Avisos de fin de prueba | `status = 'trialing'` y `trial_ends_at` en la ventana | `subscriptions_trial_idx` (parcial; 0,02 ms) |
| Pagos por revisar (proveedor) | `status = 'reported'`, del más viejo | `payments_reported_idx` (parcial; 0,04 ms) |

### 8.1 Contadores de uso

`organization_usage.professionals` cuenta las membresías que no están desactivadas (incluye invitaciones pendientes) y `active_clients` los clientes sin archivar en estado prospecto, activo o en pausa. Los mantienen los disparadores `memberships_usage` y `clients_usage` (migración 0002), que llaman a `app.bump_usage`: actualiza el contador y, si sube por encima de `app.plan_limit` del plan actual, cancela la operación con el error `plan_limit`. Nadie más puede llamar a `app.bump_usage`.

## 9. Migraciones

- Una carpeta `db/migrations` con archivos numerados que se aplican en orden y nunca se editan una vez en `main`.
- La primera migración de cada fase sale de las secciones de `db/schema.sql` marcadas con esa fase.
- Cambios grandes en tablas con datos: índices con `CREATE INDEX CONCURRENTLY`, columnas nuevas con valor por defecto constante, y llenado por lotes.
- En la opción B, la misma secuencia de migraciones se corre en el servidor del comprador.
- Catálogos iniciales en `db/seeds`: métricas estándar, grupos de intercambio, alimentos, medidas caseras, grupos musculares, ejercicios, plantilla del cuestionario semanal, textos base de consentimiento y roles base con sus permisos.

## 10. Conservación de datos (propuesta para definir)

| Dato | Propuesta |
|---|---|
| Expediente, mediciones, planes, consultas | Mientras la organización esté activa; al cancelar, exportación y conservación según contrato |
| Organización suspendida | Se conserva todo; solo se bloquea el acceso |
| Bitácora | 5 años, luego se archiva la partición |
| Notificaciones | 12 meses |
| Sesiones y tokens vencidos | 30 días |
| Supresión pedida por el cliente | Se borran o anonimizan sus datos; la bitácora conserva que se hizo |
