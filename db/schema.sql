-- =============================================================================
-- Sistema Nutricional · Esquema de base de datos (diseño de referencia)
-- PostgreSQL 16+
--
-- Este archivo es el DISEÑO completo de las tres fases. No se ejecuta tal cual
-- en producción: cada fase se aplica con migraciones versionadas que salen de
-- aquí (ver docs/base-de-datos.md). Cada tabla dice su fase en COMMENT ON TABLE.
--
-- Convenciones:
--   * Identificadores en inglés y snake_case; textos de pantalla en español.
--   * Llaves UUIDv7 (ordenadas por tiempo) generadas con app.uuid_v7().
--   * Toda tabla de una organización lleva organization_id y su llave primaria
--     empieza por organization_id. Las llaves foráneas entre tablas de la
--     organización son compuestas (organization_id, x_id): la base misma impide
--     que un registro apunte a datos de otra organización.
--   * Aislamiento por Row Level Security (RLS) con app.org_id por transacción.
--   * Estados como text + CHECK (más fácil de evolucionar que ENUM).
--   * Fechas con zona horaria (timestamptz). Unidades métricas.
-- =============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid, digest, hmac
CREATE EXTENSION IF NOT EXISTS citext;     -- correos sin distinguir mayúsculas
CREATE EXTENSION IF NOT EXISTS pg_trgm;    -- búsqueda por similitud de texto
CREATE EXTENSION IF NOT EXISTS btree_gin;  -- GIN compuesto (organization_id + texto)
CREATE EXTENSION IF NOT EXISTS btree_gist; -- restricción de traslape de citas
CREATE EXTENSION IF NOT EXISTS unaccent;   -- búsqueda sin tildes

CREATE SCHEMA IF NOT EXISTS app;

-- -----------------------------------------------------------------------------
-- Roles de base de datos (se crean una vez por servidor)
--   sn_owner  : dueño de los objetos; corre migraciones.
--   sn_app    : rol de las peticiones web. Sujeto a RLS. Sin acceso a credenciales.
--   sn_system : módulo de autenticación, administración de plataforma y procesos
--               de fondo que cruzan organizaciones (recordatorios). BYPASSRLS.
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sn_owner') THEN
    CREATE ROLE sn_owner NOLOGIN BYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sn_app') THEN
    CREATE ROLE sn_app NOLOGIN NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sn_system') THEN
    CREATE ROLE sn_system NOLOGIN BYPASSRLS;
  END IF;
END $$;

-- =============================================================================
-- Funciones auxiliares
-- =============================================================================

-- UUIDv7: los primeros 48 bits son el milisegundo actual. Los registros nuevos
-- caen al final del índice (inserciones rápidas) y los ids no se pueden adivinar.
CREATE OR REPLACE FUNCTION app.uuid_v7() RETURNS uuid
LANGUAGE sql VOLATILE AS $$
  SELECT encode(
    set_bit(set_bit(
      overlay(uuid_send(gen_random_uuid())
              PLACING substring(int8send(floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint) FROM 3)
              FROM 1 FOR 6),
    52, 1), 53, 1), 'hex')::uuid
$$;

-- Contexto de la petición. La API hace, dentro de cada transacción:
--   SELECT set_config('app.org_id', $org, true),
--          set_config('app.user_id', $user, true),
--          set_config('app.client_id', $clientOrEmpty, true);
-- Sin app.org_id las políticas no devuelven filas (falla cerrado).
CREATE OR REPLACE FUNCTION app.current_org_id() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.org_id', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION app.current_user_id() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

-- Solo tiene valor cuando quien navega es un CLIENTE (paciente) en su portal.
CREATE OR REPLACE FUNCTION app.current_client_id() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.client_id', true), '')::uuid $$;

-- Texto normalizado para búsquedas: minúsculas y sin tildes.
CREATE OR REPLACE FUNCTION app.normalize_text(p text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT lower(public.unaccent('public.unaccent'::regdictionary, coalesce(p, '')))
$$;

CREATE OR REPLACE FUNCTION app.touch_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- Activa RLS de organización en una tabla. Si p_client_scoped, agrega una
-- política RESTRICTIVA: cuando navega un cliente solo ve sus propias filas.
CREATE OR REPLACE FUNCTION app.enable_tenant_rls(p_table regclass, p_client_column text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', p_table);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', p_table);
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON %s
       USING (organization_id = (SELECT app.current_org_id()))
       WITH CHECK (organization_id = (SELECT app.current_org_id()))', p_table);
  IF p_client_column IS NOT NULL THEN
    EXECUTE format(
      'CREATE POLICY client_scope ON %s AS RESTRICTIVE
         USING ((SELECT app.current_client_id()) IS NULL OR %I = (SELECT app.current_client_id()))',
      p_table, p_client_column);
  END IF;
END $$;

-- Catálogos compartidos: organization_id NULL = catálogo de la plataforma.
-- Todos leen lo global y lo propio; solo se escribe lo propio.
CREATE OR REPLACE FUNCTION app.enable_catalog_rls(p_table regclass)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', p_table);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', p_table);
  EXECUTE format(
    'CREATE POLICY catalog_read ON %s FOR SELECT
       USING (organization_id IS NULL OR organization_id = (SELECT app.current_org_id()))', p_table);
  EXECUTE format(
    'CREATE POLICY catalog_write ON %s FOR ALL
       USING (organization_id = (SELECT app.current_org_id()))
       WITH CHECK (organization_id = (SELECT app.current_org_id()))', p_table);
END $$;

-- Crea particiones mensuales (mes actual + p_months_ahead). Un trabajo diario
-- la llama para que siempre existan las particiones de los próximos meses.
CREATE OR REPLACE FUNCTION app.ensure_monthly_partitions(p_table regclass, p_months_ahead int DEFAULT 3)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  m date;
BEGIN
  FOR i IN 0..p_months_ahead LOOP
    m := (date_trunc('month', now() AT TIME ZONE 'UTC') + make_interval(months => i))::date;
    EXECUTE format(
      'CREATE TABLE IF NOT EXISTS %I PARTITION OF %s FOR VALUES FROM (%L) TO (%L)',
      p_table::text || '_' || to_char(m, 'YYYYMM'), p_table,
      to_char(m, 'YYYY-MM-DD') || ' 00:00:00+00',
      to_char((m + interval '1 month')::date, 'YYYY-MM-DD') || ' 00:00:00+00');
  END LOOP;
END $$;

-- #############################################################################
-- 1. PLATAFORMA (proveedor): planes, organizaciones, suscripciones
-- #############################################################################

CREATE TABLE plans (
  id              uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  code            text NOT NULL UNIQUE,
  name            text NOT NULL,
  description     text,
  price_monthly   numeric(12,2) NOT NULL DEFAULT 0,
  currency        char(3) NOT NULL DEFAULT 'USD',
  trial_days      smallint NOT NULL DEFAULT 15,
  limits          jsonb NOT NULL DEFAULT '{}',   -- {"max_professionals":3,"max_active_clients":150,"storage_mb":5120,"ai_requests_month":200}
  features        jsonb NOT NULL DEFAULT '{}',   -- {"training":true,"chat":false,...}
  is_public       boolean NOT NULL DEFAULT true,
  is_active       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE plans IS 'Fase 1. Planes comerciales del alquiler: precio, límites y módulos.';

CREATE TABLE organizations (
  id                 uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  slug               citext NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]([a-z0-9-]{1,61}[a-z0-9])?$'),
  name               text NOT NULL,
  legal_name         text,
  tax_id             text,
  country_code       char(2) NOT NULL DEFAULT 'CR',
  timezone           text NOT NULL DEFAULT 'America/Costa_Rica',
  locale             text NOT NULL DEFAULT 'es-CR',
  currency           char(3) NOT NULL DEFAULT 'CRC',
  status             text NOT NULL DEFAULT 'active'  -- D139: nace activa; 'trial' y 'past_due' ya no se asignan
                     CHECK (status IN ('trial','active','past_due','suspended','cancelled','archived')),
  trial_ends_at      timestamptz,                    -- sin uso desde D139
  suspended_at       timestamptz,
  suspension_reason  text,
  require_member_mfa boolean NOT NULL DEFAULT false, -- el dueño exige el segundo factor al equipo (D103)
  settings           jsonb NOT NULL DEFAULT '{}',  -- inicio de semana, meta de agua por defecto, hora de cierre del día...
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE organizations IS 'Fase 1. Inquilino: la empresa o profesional que alquila. Un nutricionista solo es una organización de una persona. Suspender cambia status y nunca borra datos.';
CREATE INDEX organizations_status_idx ON organizations (status);

CREATE TABLE organization_branding (
  organization_id  uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  display_name     text,
  logo_file_id     uuid,
  favicon_file_id  uuid,
  theme            jsonb NOT NULL DEFAULT '{}',   -- tokens extra del tema (radio de bordes, modo oscuro...)
  updated_at       timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE organization_branding IS 'Fase 1. Nombre visible y logo de cada organización. Colores y letras son fijos, los del tema de la plataforma (D137). Sin fila = nombre de la organización y sus iniciales.';

CREATE TABLE organization_domains (
  organization_id  uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  hostname         citext NOT NULL UNIQUE,
  kind             text NOT NULL CHECK (kind IN ('subdomain','custom')),
  is_primary       boolean NOT NULL DEFAULT false,
  verified_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id)
);
COMMENT ON TABLE organization_domains IS 'Fase 3. Dominios propios (consultorio.com). En fase 1 se usa el subdominio = slug.';

CREATE TABLE organization_usage (
  organization_id    uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  professionals      int NOT NULL DEFAULT 0,
  active_clients     int NOT NULL DEFAULT 0,
  storage_bytes      bigint NOT NULL DEFAULT 0,
  ai_requests_month  int NOT NULL DEFAULT 0,
  usage_month        date NOT NULL DEFAULT date_trunc('month', now())::date,
  updated_at         timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE organization_usage IS 'Fase 1. Contadores para validar límites del plan sin hacer count(*) sobre tablas grandes.';

CREATE TABLE organization_sequences (
  organization_id  uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name             text NOT NULL,             -- 'client_code', 'invoice_number'
  next_value       bigint NOT NULL DEFAULT 1,
  PRIMARY KEY (organization_id, name)
);
COMMENT ON TABLE organization_sequences IS 'Fase 1. Consecutivos por organización (número de expediente). UPDATE ... RETURNING, sin una secuencia por inquilino.';

CREATE TABLE subscriptions (
  organization_id       uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id                    uuid NOT NULL DEFAULT app.uuid_v7(),
  plan_id               uuid NOT NULL REFERENCES plans(id),
  status                text NOT NULL
                        CHECK (status IN ('trialing','active','past_due','suspended','cancelled','expired')),
  billing_cycle         text NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly','annual')),
  price                 numeric(12,2) NOT NULL,
  currency              char(3) NOT NULL,
  trial_starts_at       timestamptz,
  trial_ends_at         timestamptz,
  current_period_start  timestamptz,
  current_period_end    timestamptz,
  cancel_at             timestamptz,
  cancelled_at          timestamptz,
  external_ref          text,
  notes                 text,
  next_plan_id          uuid REFERENCES plans(id),   -- fase 3: plan que cobra la próxima renovación (D131)
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id)
);
COMMENT ON TABLE subscriptions IS 'Fase 1. Sin uso desde D139: el sistema no tiene prueba ni cobro y una organización sin suscripción no tiene límites de plan. Se conserva la historia.';
CREATE UNIQUE INDEX subscriptions_one_current_uq ON subscriptions (organization_id)
  WHERE status IN ('trialing','active','past_due','suspended');
CREATE INDEX subscriptions_due_idx ON subscriptions (status, current_period_end);
CREATE INDEX subscriptions_trial_idx ON subscriptions (trial_ends_at) WHERE status = 'trialing';

CREATE TABLE subscription_events (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  subscription_id  uuid NOT NULL,
  event_type       text NOT NULL CHECK (event_type IN
                   ('trial_started','trial_extended','activated','payment_received','past_due',
                    'suspended','reactivated','plan_changed','cancelled','expired')),
  occurred_at      timestamptz NOT NULL DEFAULT now(),
  actor_user_id    uuid,
  details          jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, subscription_id) REFERENCES subscriptions(organization_id, id)
);
COMMENT ON TABLE subscription_events IS 'Fase 1. Historia de la suscripción (quién suspendió, cuándo se reactivó).';
CREATE INDEX subscription_events_sub_idx ON subscription_events (organization_id, subscription_id, occurred_at DESC);

-- #############################################################################
-- 2. IDENTIDAD Y ACCESO
-- #############################################################################

-- Una persona = una cuenta (un correo), que puede pertenecer a varias
-- organizaciones como profesional y/o ser cliente en varias.
CREATE TABLE users (
  id                  uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  email               citext NOT NULL UNIQUE,
  password_hash       text,                       -- argon2id; NULL mientras la invitación no se acepta
  first_name          text NOT NULL,
  last_name           text NOT NULL,
  phone               text,
  avatar_url          text,
  locale              text NOT NULL DEFAULT 'es-CR',
  timezone            text NOT NULL DEFAULT 'America/Costa_Rica',
  status              text NOT NULL DEFAULT 'active' CHECK (status IN ('active','locked','disabled')),
  email_verified_at   timestamptz,
  mfa_enabled         boolean NOT NULL DEFAULT false,
  last_login_at       timestamptz,
  failed_login_count  smallint NOT NULL DEFAULT 0,
  locked_until        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE users IS 'Fase 1. Cuentas de acceso (global, no pertenece a una organización). El rol sn_app no puede leer password_hash.';

CREATE TABLE platform_staff (
  user_id     uuid PRIMARY KEY REFERENCES users(id),
  role        text NOT NULL CHECK (role IN ('owner','support','billing')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE platform_staff IS 'Fase 1. Administradores de la plataforma (el proveedor).';

CREATE TABLE user_sessions (
  id                  uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organization_id     uuid REFERENCES organizations(id),
  session_kind        text NOT NULL DEFAULT 'member' CHECK (session_kind IN ('member','client')),  -- perfil con el que entró
  refresh_token_hash  bytea NOT NULL UNIQUE,      -- SHA-256 del token; el token nunca se guarda
  user_agent          text,
  ip                  inet,
  created_at          timestamptz NOT NULL DEFAULT now(),
  last_used_at        timestamptz NOT NULL DEFAULT now(),
  expires_at          timestamptz NOT NULL,
  revoked_at          timestamptz,
  replaced_by         uuid
);
COMMENT ON TABLE user_sessions IS 'Fase 1. Sesiones con refresh token rotativo. Solo el rol sn_system (módulo de autenticación) accede.';
CREATE INDEX user_sessions_user_idx ON user_sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX user_sessions_expires_idx ON user_sessions (expires_at);

CREATE TABLE auth_tokens (
  id               uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  user_id          uuid REFERENCES users(id) ON DELETE CASCADE,
  organization_id  uuid REFERENCES organizations(id),
  purpose          text NOT NULL CHECK (purpose IN ('email_verification','password_reset','invitation','mfa_challenge')),
  token_hash       bytea NOT NULL UNIQUE,
  payload          jsonb NOT NULL DEFAULT '{}',
  expires_at       timestamptz NOT NULL,
  used_at          timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE auth_tokens IS 'Fase 1. Tokens de un solo uso: verificar correo, recuperar contraseña, invitaciones y el paso del segundo factor al ingresar. Solo sn_system.';
CREATE INDEX auth_tokens_user_idx ON auth_tokens (user_id, purpose) WHERE used_at IS NULL;
CREATE INDEX auth_tokens_org_user_idx ON auth_tokens (organization_id, user_id, purpose) WHERE used_at IS NULL;

CREATE TABLE user_mfa_factors (
  id              uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind            text NOT NULL DEFAULT 'totp' CHECK (kind IN ('totp')),
  secret_enc      bytea NOT NULL,
  confirmed_at    timestamptz,
  last_used_step  bigint,                       -- último paso de 30 s aceptado: el mismo código no sirve dos veces
  last_used_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE user_mfa_factors IS 'Fase 2. Segundo factor (app autenticadora) de cada cuenta, con el secreto cifrado. Solo sn_system.';
CREATE UNIQUE INDEX user_mfa_factors_user_uq ON user_mfa_factors (user_id);

CREATE TABLE user_mfa_recovery_codes (
  id          uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash   bytea NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE user_mfa_recovery_codes IS 'Fase 2. Códigos de recuperación del segundo factor, de un solo uso. Solo el hash. Solo sn_system.';
CREATE INDEX user_mfa_recovery_codes_user_idx ON user_mfa_recovery_codes (user_id) WHERE used_at IS NULL;

CREATE TABLE specialties (
  code        text PRIMARY KEY,                   -- 'nutrition', 'training', 'psychology'...
  name        text NOT NULL,
  is_active   boolean NOT NULL DEFAULT true
);
COMMENT ON TABLE specialties IS 'Fase 1. Catálogo global de especialidades. Agregar una especialidad nueva es insertar una fila.';

CREATE TABLE roles (
  organization_id  uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  key              text NOT NULL,                 -- 'owner','nutritionist','trainer','assistant' o uno propio
  name             text NOT NULL,
  description      text,
  is_system        boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, key)
);
COMMENT ON TABLE roles IS 'Fase 1. Roles por organización. Al crear la organización se copian los roles base; el dueño puede crear otros.';

CREATE TABLE role_permissions (
  organization_id  uuid NOT NULL,
  role_id          uuid NOT NULL,
  permission       text NOT NULL,                 -- catálogo en código: 'clients.read', 'nutrition.plans.write'...
  PRIMARY KEY (organization_id, role_id, permission),
  FOREIGN KEY (organization_id, role_id) REFERENCES roles(organization_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE role_permissions IS 'Fase 1. Permisos de cada rol. El catálogo de permisos vive en packages/shared.';

CREATE TABLE memberships (
  organization_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id                  uuid NOT NULL DEFAULT app.uuid_v7(),
  user_id             uuid NOT NULL REFERENCES users(id),
  role_id             uuid NOT NULL,
  specialty_code      text REFERENCES specialties(code),
  professional_title  text,                       -- "Lic. en Nutrición"
  license_number      text,                       -- código del colegio profesional
  bio                 text,
  status              text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','active','disabled')),
  invited_by          uuid,
  joined_at           timestamptz,
  disabled_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, user_id),
  FOREIGN KEY (organization_id, role_id) REFERENCES roles(organization_id, id)
);
COMMENT ON TABLE memberships IS 'Fase 1. Profesionales y personal de la organización con su rol y especialidad.';
CREATE INDEX memberships_user_idx ON memberships (user_id);

-- #############################################################################
-- 3. ARCHIVOS (metadatos; el contenido vive en almacenamiento S3/MinIO)
-- #############################################################################

CREATE TABLE files (
  organization_id  uuid NOT NULL REFERENCES organizations(id),
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id        uuid,
  uploaded_by      uuid REFERENCES users(id),
  purpose          text NOT NULL CHECK (purpose IN ('client_document','progress_photo','device_report',
                   'exercise_media','branding','plan_pdf','report_pdf','export','message_attachment','consent_evidence')),
  storage_bucket   text NOT NULL,
  storage_key      text NOT NULL,                 -- org/{org}/client/{client}/{purpose}/{id}
  original_name    text,
  mime_type        text NOT NULL,
  size_bytes       bigint NOT NULL CHECK (size_bytes >= 0),
  sha256           bytea,
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','ready','quarantined','deleted')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz,
  PRIMARY KEY (organization_id, id),
  UNIQUE (storage_bucket, storage_key)
);
COMMENT ON TABLE files IS 'Fase 1. Metadatos de archivos. Subida y descarga con URLs firmadas de corta duración; nunca binarios en la base.';
CREATE INDEX files_client_idx ON files (organization_id, client_id, purpose, created_at DESC) WHERE client_id IS NOT NULL;
CREATE INDEX files_pending_idx ON files (created_at) WHERE status = 'pending';

-- #############################################################################
-- 4. CLIENTES Y EXPEDIENTE
-- #############################################################################

CREATE TABLE clients (
  organization_id        uuid NOT NULL REFERENCES organizations(id),
  id                     uuid NOT NULL DEFAULT app.uuid_v7(),
  user_id                uuid REFERENCES users(id),   -- NULL hasta que el cliente crea su acceso
  code                   text NOT NULL,              -- número de expediente por organización
  first_name             text NOT NULL,
  last_name              text NOT NULL,
  -- Nombre, número y correo sin tildes, para buscar con una sola condición (índice de trigramas).
  search_text            text GENERATED ALWAYS AS
                           (app.normalize_text(first_name || ' ' || last_name || ' ' || code || ' ' || coalesce(email::text, ''))) STORED,
  birth_date             date,
  sex                    text CHECK (sex IN ('female','male')),  -- sexo biológico, lo usan las fórmulas
  gender_identity        text,
  email                  citext,
  phone                  text,
  national_id_enc        bytea,                      -- cédula cifrada en la aplicación (AES-256-GCM)
  national_id_hash       bytea,                      -- HMAC de la cédula, para detectar duplicados sin descifrar
  city                   text,
  occupation             text,
  emergency_contact      jsonb,
  status                 text NOT NULL DEFAULT 'active'
                         CHECK (status IN ('prospect','active','paused','discharged','archived')),
  source                 text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','public_site','import','referral')),
  primary_membership_id  uuid,
  tags                   text[] NOT NULL DEFAULT '{}',
  custom_fields          jsonb NOT NULL DEFAULT '{}',
  created_by             uuid,
  updated_by             uuid,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  archived_at            timestamptz,
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, code),
  FOREIGN KEY (organization_id, primary_membership_id) REFERENCES memberships(organization_id, id)
);
COMMENT ON TABLE clients IS 'Fase 1. Cliente o paciente de la organización (perfil y datos personales). Nunca se borra físicamente; se archiva.';
CREATE UNIQUE INDEX clients_user_uq ON clients (organization_id, user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX clients_email_uq ON clients (organization_id, email) WHERE email IS NOT NULL AND archived_at IS NULL;
CREATE INDEX clients_national_id_idx ON clients (organization_id, national_id_hash) WHERE national_id_hash IS NOT NULL;
CREATE INDEX clients_search_idx ON clients USING gin (organization_id, search_text gin_trgm_ops);
-- Orden alfabético español sin depender de la configuración regional de la base.
CREATE INDEX clients_list_idx ON clients (organization_id, last_name COLLATE "es-x-icu", first_name COLLATE "es-x-icu", id);
CREATE INDEX clients_primary_prof_idx ON clients (organization_id, primary_membership_id, status);
CREATE INDEX clients_user_idx ON clients (user_id) WHERE user_id IS NOT NULL;

CREATE TABLE client_care_team (
  organization_id  uuid NOT NULL,
  client_id        uuid NOT NULL,
  membership_id    uuid NOT NULL,
  role             text NOT NULL DEFAULT 'support' CHECK (role IN ('primary','support')),
  specialty_code   text REFERENCES specialties(code),
  assigned_at      timestamptz NOT NULL DEFAULT now(),
  ended_at         timestamptz,
  PRIMARY KEY (organization_id, client_id, membership_id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, membership_id) REFERENCES memberships(organization_id, id)
);
COMMENT ON TABLE client_care_team IS 'Fase 1. Qué profesionales atienden a cada cliente (nutricionista + entrenador). Base del permiso "solo mis clientes".';
CREATE INDEX client_care_team_member_idx ON client_care_team (organization_id, membership_id) WHERE ended_at IS NULL;

CREATE TABLE client_intake (
  organization_id   uuid NOT NULL,
  client_id         uuid NOT NULL,
  goals             text[] NOT NULL DEFAULT '{}',   -- 'fat_loss','muscle_gain','health','performance'...
  goal_notes        text,
  activity_level    text CHECK (activity_level IN ('sedentary','light','moderate','active','very_active')),
  sleep_hours       numeric(3,1),
  stress_level      smallint CHECK (stress_level BETWEEN 1 AND 10),
  smoking           text CHECK (smoking IN ('no','occasional','yes')),
  alcohol           text CHECK (alcohol IN ('no','occasional','frequent')),
  meals_per_day     smallint,
  water_intake_l    numeric(4,2),
  eating_habits     jsonb NOT NULL DEFAULT '{}',
  food_preferences  text,
  observations      text,                           -- observaciones del profesional
  custom_fields     jsonb NOT NULL DEFAULT '{}',
  updated_by        uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, client_id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id)
);
COMMENT ON TABLE client_intake IS 'Fase 1. Objetivos, hábitos y preferencias del cliente (1 a 1 con clients).';

CREATE TABLE client_conditions (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id        uuid NOT NULL,
  kind             text NOT NULL CHECK (kind IN ('food_allergy','drug_allergy','intolerance','disease',
                   'personal_history','family_history','injury','surgery','restriction')),
  name             text NOT NULL,
  code             text,                           -- alérgeno o código estándar ('gluten','lactose','peanut')
  severity         text CHECK (severity IN ('mild','moderate','severe','life_threatening')),
  relationship     text,                           -- antecedente familiar: 'madre', 'padre'...
  details          text,
  onset_date       date,
  resolved_at      date,
  is_active        boolean NOT NULL DEFAULT true,
  recorded_by      uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id)
);
COMMENT ON TABLE client_conditions IS 'Fase 1. Alergias, intolerancias, enfermedades, antecedentes, lesiones, cirugías y restricciones. Estructurado para avisar al armar un plan.';
CREATE INDEX client_conditions_client_idx ON client_conditions (organization_id, client_id, kind) WHERE is_active;

CREATE TABLE client_medications (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id        uuid NOT NULL,
  kind             text NOT NULL CHECK (kind IN ('medication','supplement')),
  name             text NOT NULL,
  dose             text,
  frequency        text,
  reason           text,
  timing_note      text,                          -- "después de almorzar"
  scheduled_time   time,                          -- hora del recordatorio
  days_of_week     smallint CHECK (days_of_week BETWEEN 1 AND 127), -- NULL = no va en el checklist
  started_on       date,
  ended_on         date,
  is_active        boolean NOT NULL DEFAULT true,
  notes            text,
  recorded_by      uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id)
);
COMMENT ON TABLE client_medications IS 'Fase 1. Medicamentos y suplementos del cliente. Con days_of_week van en su checklist diario y sus recordatorios (D156).';
CREATE INDEX client_medications_client_idx ON client_medications (organization_id, client_id) WHERE is_active;
CREATE INDEX client_medications_checklist_idx ON client_medications (organization_id, client_id) WHERE days_of_week IS NOT NULL;

CREATE TABLE custom_field_definitions (
  organization_id  uuid NOT NULL REFERENCES organizations(id),
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  entity           text NOT NULL CHECK (entity IN ('client','client_intake','consultation','measurement_session')),
  key              text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,62}$'),
  label            text NOT NULL,
  field_type       text NOT NULL CHECK (field_type IN ('text','long_text','number','date','boolean','select','multiselect')),
  options          jsonb,                          -- opciones de select / multiselect
  unit             text,
  is_required      boolean NOT NULL DEFAULT false,
  section          text,
  sort_order       smallint NOT NULL DEFAULT 0,
  specialty_code   text REFERENCES specialties(code),
  archived_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, entity, key)
);
COMMENT ON TABLE custom_field_definitions IS 'Fase 1. Campos configurables del expediente. Los valores se guardan en la columna custom_fields (jsonb) de la entidad y la API los valida contra esta definición.';

CREATE TABLE consultations (
  organization_id    uuid NOT NULL,
  id                 uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id          uuid NOT NULL,
  membership_id      uuid NOT NULL,
  specialty_code     text REFERENCES specialties(code),
  appointment_id     uuid,
  consultation_type  text NOT NULL DEFAULT 'follow_up' CHECK (consultation_type IN ('initial','follow_up','control','other')),
  occurred_at        timestamptz NOT NULL,
  duration_min       smallint,
  reason             text,
  notes              text,
  assessment         text,
  plan_notes         text,
  next_visit_on      date,
  custom_fields      jsonb NOT NULL DEFAULT '{}',
  closed_at          timestamptz,                  -- cerrada: ya no se edita, solo se agregan notas
  created_by         uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, membership_id) REFERENCES memberships(organization_id, id)
);
COMMENT ON TABLE consultations IS 'Fase 1. Historial de consultas. El cliente no ve las notas del profesional.';
CREATE INDEX consultations_client_idx ON consultations (organization_id, client_id, occurred_at DESC);
CREATE INDEX consultations_member_idx ON consultations (organization_id, membership_id, occurred_at DESC);

CREATE TABLE client_documents (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id        uuid NOT NULL,
  file_id          uuid NOT NULL,
  category         text NOT NULL CHECK (category IN ('lab_result','medical_report','consent','device_report','other')),
  title            text NOT NULL,
  document_date    date,
  notes            text,
  uploaded_by      uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, file_id) REFERENCES files(organization_id, id)
);
COMMENT ON TABLE client_documents IS 'Fase 1. Documentos adjuntos al expediente (exámenes, referencias).';
CREATE INDEX client_documents_client_idx ON client_documents (organization_id, client_id, created_at DESC) WHERE deleted_at IS NULL;

-- Consentimiento informado (Ley 8968: datos sensibles requieren consentimiento expreso).
CREATE TABLE consent_documents (
  id               uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  organization_id  uuid REFERENCES organizations(id),   -- NULL = plantilla de la plataforma
  kind             text NOT NULL CHECK (kind IN ('data_processing','sensitive_data','progress_photos',
                   'ai_processing','communications','terms')),
  version          int NOT NULL,
  title            text NOT NULL,
  body_md          text NOT NULL,
  effective_from   date NOT NULL,
  published_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE consent_documents IS 'Fase 1. Textos de consentimiento versionados. Un texto publicado no se edita: se publica una versión nueva.';
CREATE UNIQUE INDEX consent_documents_version_uq
  ON consent_documents (coalesce(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), kind, version);

CREATE TABLE client_consents (
  organization_id      uuid NOT NULL,
  id                   uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id            uuid NOT NULL,
  consent_document_id  uuid NOT NULL REFERENCES consent_documents(id),
  kind                 text NOT NULL,             -- copia de consent_documents.kind para consultar rápido
  granted              boolean NOT NULL,
  decided_at           timestamptz NOT NULL DEFAULT now(),
  revoked_at           timestamptz,
  method               text NOT NULL CHECK (method IN ('web','in_person','paper')),
  recorded_by          uuid,
  ip                   inet,
  user_agent           text,
  evidence_file_id     uuid,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, evidence_file_id) REFERENCES files(organization_id, id)
);
COMMENT ON TABLE client_consents IS 'Fase 1. Cada decisión de consentimiento del cliente (otorgar o revocar). El estado vigente es la última por tipo.';
CREATE INDEX client_consents_current_idx ON client_consents (organization_id, client_id, kind, decided_at DESC);

-- #############################################################################
-- 5. MEDICIONES Y CÁLCULOS
-- #############################################################################

CREATE TABLE metric_definitions (
  id               uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  organization_id  uuid REFERENCES organizations(id),   -- NULL = métrica estándar de la plataforma
  code             text NOT NULL,                 -- 'weight','height','bmi','body_fat_pct','waist','triceps_skinfold'...
  name             text NOT NULL,
  category         text NOT NULL CHECK (category IN ('anthropometry','body_composition','circumference',
                   'skinfold','diameter','vital','biochemical','performance','energy')),
  unit             text NOT NULL,                 -- 'kg','cm','mm','%','kcal','mg/dL'
  decimals         smallint NOT NULL DEFAULT 1,
  min_value        numeric,
  max_value        numeric,
  is_calculated    boolean NOT NULL DEFAULT false,
  formula_code     text,                          -- 'bmi','mifflin_st_jeor','durnin_womersley'... (en packages/shared)
  display_order    smallint NOT NULL DEFAULT 0,
  is_active        boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE metric_definitions IS 'Fase 1. Catálogo de mediciones. Agregar una medición (o un campo de InBody) es una fila, no una columna nueva.';
CREATE UNIQUE INDEX metric_definitions_code_uq
  ON metric_definitions (coalesce(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), code);

CREATE TABLE measurement_sessions (
  organization_id      uuid NOT NULL,
  id                   uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id            uuid NOT NULL,
  membership_id        uuid,
  consultation_id      uuid,
  measured_at          timestamptz NOT NULL,
  source               text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','device_report','client_self')),
  device_report_id     uuid,
  formula_set_version  text NOT NULL DEFAULT '1',  -- versión de las fórmulas usadas para los cálculos
  notes                text,
  custom_fields        jsonb NOT NULL DEFAULT '{}',
  created_by           uuid,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, membership_id) REFERENCES memberships(organization_id, id),
  FOREIGN KEY (organization_id, consultation_id) REFERENCES consultations(organization_id, id)
);
COMMENT ON TABLE measurement_sessions IS 'Fase 1. Una toma de medidas (evaluación) en una fecha.';
CREATE INDEX measurement_sessions_client_idx ON measurement_sessions (organization_id, client_id, measured_at DESC);

CREATE TABLE measurement_values (
  organization_id  uuid NOT NULL,
  session_id       uuid NOT NULL,
  metric_id        uuid NOT NULL REFERENCES metric_definitions(id),
  client_id        uuid NOT NULL,                 -- copia de la sesión: gráficos sin JOIN
  measured_at      timestamptz NOT NULL,          -- copia de la sesión: gráficos sin JOIN
  value            numeric(12,4) NOT NULL,
  is_calculated    boolean NOT NULL DEFAULT false,
  formula_code     text,
  PRIMARY KEY (organization_id, session_id, metric_id),
  FOREIGN KEY (organization_id, session_id) REFERENCES measurement_sessions(organization_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE measurement_values IS 'Fase 1. Un valor por medición. Medidos e indicadores calculados (IMC, % grasa, GEB) se guardan igual, con la fórmula usada.';
-- Evolución de una métrica de un cliente y su último valor: solo índice, sin JOIN.
CREATE INDEX measurement_values_series_idx
  ON measurement_values (organization_id, client_id, metric_id, measured_at DESC) INCLUDE (value);

-- Mantiene measured_at y client_id de measurement_values iguales a los de la sesión.
CREATE OR REPLACE FUNCTION app.sync_measurement_values() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.measured_at IS DISTINCT FROM OLD.measured_at OR NEW.client_id IS DISTINCT FROM OLD.client_id THEN
    UPDATE measurement_values
       SET measured_at = NEW.measured_at, client_id = NEW.client_id
     WHERE organization_id = NEW.organization_id AND session_id = NEW.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER measurement_sessions_sync AFTER UPDATE ON measurement_sessions
  FOR EACH ROW EXECUTE FUNCTION app.sync_measurement_values();

-- #############################################################################
-- 6. NUTRICIÓN: alimentos y planes alimenticios
-- #############################################################################

CREATE TABLE food_groups (
  id                 uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  organization_id    uuid REFERENCES organizations(id),
  code               text NOT NULL,               -- 'dairy','starch','protein','fat','fruit','vegetable','sugar'
  name               text NOT NULL,
  exchange_kcal      numeric(7,2),                -- aporte de 1 intercambio (porción)
  exchange_protein_g numeric(7,2),
  exchange_carbs_g   numeric(7,2),
  exchange_fat_g     numeric(7,2),
  sort_order         smallint NOT NULL DEFAULT 0,
  created_at         timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE food_groups IS 'Fase 1. Grupos del sistema de intercambios (porciones por grupo).';
CREATE UNIQUE INDEX food_groups_code_uq
  ON food_groups (coalesce(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), code);

CREATE TABLE foods (
  id               uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  organization_id  uuid REFERENCES organizations(id),   -- NULL = base de alimentos de la plataforma
  food_group_id    uuid REFERENCES food_groups(id),
  name             text NOT NULL,
  search_text      text GENERATED ALWAYS AS (app.normalize_text(name)) STORED,
  brand            text,
  source           text NOT NULL DEFAULT 'custom',  -- tabla de composición de origen
  source_ref       text,
  kcal_100g        numeric(8,2),
  protein_g_100g   numeric(8,2),
  carbs_g_100g     numeric(8,2),
  fat_g_100g       numeric(8,2),
  fiber_g_100g     numeric(8,2),
  sugar_g_100g     numeric(8,2),
  sodium_mg_100g   numeric(8,2),
  nutrients        jsonb NOT NULL DEFAULT '{}',    -- micronutrientes
  allergen_codes   text[] NOT NULL DEFAULT '{}',   -- se cruzan con client_conditions.code
  is_active        boolean NOT NULL DEFAULT true,
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE foods IS 'Fase 1. Alimentos con su composición por 100 g. Catálogo global más los alimentos propios de cada organización.';
CREATE INDEX foods_search_idx ON foods USING gin (search_text gin_trgm_ops);
CREATE INDEX foods_org_idx ON foods (organization_id) WHERE organization_id IS NOT NULL;
CREATE INDEX foods_allergens_idx ON foods USING gin (allergen_codes);

CREATE TABLE food_portions (
  id               uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  food_id          uuid NOT NULL REFERENCES foods(id) ON DELETE CASCADE,
  organization_id  uuid REFERENCES organizations(id),
  name             text NOT NULL,                 -- '1 taza', '1 cucharada', '1 unidad mediana'
  grams            numeric(8,2) NOT NULL,
  is_default       boolean NOT NULL DEFAULT false
);
COMMENT ON TABLE food_portions IS 'Fase 1. Medidas caseras de cada alimento en gramos.';
CREATE INDEX food_portions_food_idx ON food_portions (food_id);

CREATE TABLE meal_plans (
  organization_id   uuid NOT NULL,
  id                uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id         uuid,                          -- NULL = plantilla reutilizable
  is_template       boolean NOT NULL DEFAULT false,
  title             text NOT NULL,
  status            text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  plan_type         text NOT NULL DEFAULT 'mixed' CHECK (plan_type IN ('exchanges','menu','mixed')),
  valid_from        date,
  valid_to          date,
  energy_kcal       numeric(7,1),
  protein_g         numeric(7,1),
  carbs_g           numeric(7,1),
  fat_g             numeric(7,1),
  water_goal_ml     int,
  notes             text,                          -- indicaciones generales
  based_on_plan_id  uuid,                          -- de qué plan o plantilla salió
  version           int NOT NULL DEFAULT 1,
  created_by        uuid,
  published_at      timestamptz,
  archived_at       timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  CHECK (is_template = (client_id IS NULL)),
  CHECK (NOT is_template OR status <> 'active')
);
COMMENT ON TABLE meal_plans IS 'Fase 1. Plan alimenticio. Un plan publicado no cambia de estructura: cambios grandes crean una versión nueva y la anterior queda en el historial.';
CREATE UNIQUE INDEX meal_plans_one_active_uq ON meal_plans (organization_id, client_id) WHERE status = 'active';
CREATE INDEX meal_plans_client_idx ON meal_plans (organization_id, client_id, created_at DESC) WHERE client_id IS NOT NULL;
CREATE INDEX meal_plans_templates_idx ON meal_plans (organization_id, title) WHERE is_template;

CREATE TABLE meal_plan_meals (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  meal_plan_id     uuid NOT NULL,
  meal_type        text NOT NULL CHECK (meal_type IN ('breakfast','morning_snack','lunch','afternoon_snack',
                   'dinner','evening_snack','pre_workout','post_workout','other')),
  name             text NOT NULL,                 -- "Desayuno"
  sort_order       smallint NOT NULL DEFAULT 0,
  scheduled_time   time,                          -- hora sugerida, base de los recordatorios
  days_of_week     smallint NOT NULL DEFAULT 127 CHECK (days_of_week BETWEEN 1 AND 127), -- máscara lun=1 ... dom=64
  energy_kcal      numeric(7,1),
  exchanges        jsonb NOT NULL DEFAULT '{}',   -- {"starch":2,"protein":1.5,"fat":1}
  instructions     text,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, meal_plan_id) REFERENCES meal_plans(organization_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE meal_plan_meals IS 'Fase 1. Tiempos de comida del plan (desayuno, almuerzo...). Cada uno es una casilla del checklist diario.';
CREATE INDEX meal_plan_meals_plan_idx ON meal_plan_meals (organization_id, meal_plan_id, sort_order);

CREATE TABLE meal_plan_options (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  meal_id          uuid NOT NULL,
  label            text NOT NULL,                 -- "Opción 1"
  sort_order       smallint NOT NULL DEFAULT 0,
  notes            text,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, meal_id) REFERENCES meal_plan_meals(organization_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE meal_plan_options IS 'Fase 1. Opciones intercambiables de un mismo tiempo de comida.';
CREATE INDEX meal_plan_options_meal_idx ON meal_plan_options (organization_id, meal_id, sort_order);

CREATE TABLE meal_plan_items (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  option_id        uuid NOT NULL,
  food_id          uuid REFERENCES foods(id),
  food_portion_id  uuid REFERENCES food_portions(id),
  description      text,                          -- texto libre si no viene de la base de alimentos
  quantity         numeric(8,2),
  unit             text,                          -- 'g','ml','taza','unidad'
  grams            numeric(8,2),
  energy_kcal      numeric(7,1),                  -- copia calculada al guardar (el plan no cambia si cambia el alimento)
  protein_g        numeric(7,1),
  carbs_g          numeric(7,1),
  fat_g            numeric(7,1),
  sort_order       smallint NOT NULL DEFAULT 0,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, option_id) REFERENCES meal_plan_options(organization_id, id) ON DELETE CASCADE,
  CHECK (food_id IS NOT NULL OR description IS NOT NULL)
);
COMMENT ON TABLE meal_plan_items IS 'Fase 1. Alimentos y cantidades de cada opción.';
CREATE INDEX meal_plan_items_option_idx ON meal_plan_items (organization_id, option_id, sort_order);

CREATE TABLE meal_plan_supplements (
  organization_id       uuid NOT NULL,
  id                    uuid NOT NULL DEFAULT app.uuid_v7(),
  meal_plan_id          uuid NOT NULL,
  name                  text NOT NULL,
  dose                  text,
  timing_note           text,                     -- "con el desayuno"
  scheduled_time        time,
  days_of_week          smallint NOT NULL DEFAULT 127 CHECK (days_of_week BETWEEN 1 AND 127),
  sort_order            smallint NOT NULL DEFAULT 0,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, meal_plan_id) REFERENCES meal_plans(organization_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE meal_plan_supplements IS 'Fase 1. Suplementos de las plantillas. En los planes de un cliente ya no se usan: van en client_medications (D156).';
CREATE INDEX meal_plan_supplements_plan_idx ON meal_plan_supplements (organization_id, meal_plan_id);

-- #############################################################################
-- 7. CUMPLIMIENTO DIARIO (checklist) y resumen de adherencia
-- #############################################################################

-- Solo se guarda lo que el cliente marca (no se generan filas pendientes).
-- Lo pendiente se deduce del plan vigente menos lo marcado.
CREATE TABLE checklist_entries (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  entry_date       date NOT NULL,                 -- día del cliente en su zona horaria
  client_id        uuid NOT NULL,
  item_type        text NOT NULL CHECK (item_type IN ('meal','supplement','water','workout','food')),
  ref_id           uuid,                          -- meal_plan_meals.id / meal_plan_supplements.id / routine_sessions.id / meal_plan_items.id (food, D163)
  plan_id          uuid,                          -- meal_plans.id o training_routines.id vigente ese día
  status           text NOT NULL DEFAULT 'done' CHECK (status IN ('done','skipped')),
  meal_option_id   uuid,                          -- qué opción del menú comió
  quantity_ml      int CHECK (quantity_ml > 0),   -- solo agua; puede haber varios registros por día
  note             text,
  recorded_at      timestamptz NOT NULL DEFAULT now(),
  recorded_by      uuid,
  PRIMARY KEY (organization_id, entry_date, id),
  CHECK ((item_type = 'water') = (quantity_ml IS NOT NULL)),
  CHECK (item_type = 'water' OR ref_id IS NOT NULL)
) PARTITION BY RANGE (entry_date);
COMMENT ON TABLE checklist_entries IS 'Fase 1. Casillas marcadas por el cliente: comidas, suplementos, agua y entrenamiento. Particionada por mes.';
CREATE UNIQUE INDEX checklist_entries_once_uq
  ON checklist_entries (organization_id, client_id, entry_date, item_type, ref_id) WHERE item_type <> 'water';
CREATE INDEX checklist_entries_client_day_idx ON checklist_entries (organization_id, client_id, entry_date);

-- Una fila por cliente por día. Se actualiza en cada marca y un trabajo nocturno
-- "cierra el día" (fija lo planificado aunque el cliente no haya marcado nada).
-- Reportes y tendencias leen de aquí: 365 filas por cliente al año.
CREATE TABLE daily_adherence (
  organization_id      uuid NOT NULL,
  client_id            uuid NOT NULL,
  day                  date NOT NULL,
  meal_plan_id         uuid,
  routine_id           uuid,
  meals_planned        smallint NOT NULL DEFAULT 0,
  meals_done           smallint NOT NULL DEFAULT 0,
  supplements_planned  smallint NOT NULL DEFAULT 0,
  supplements_done     smallint NOT NULL DEFAULT 0,
  water_goal_ml        int NOT NULL DEFAULT 0,
  water_ml             int NOT NULL DEFAULT 0,
  workouts_planned     smallint NOT NULL DEFAULT 0,
  workouts_done        smallint NOT NULL DEFAULT 0,
  score_pct            numeric(5,2),              -- adherencia general del día
  is_closed            boolean NOT NULL DEFAULT false,
  updated_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, client_id, day),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id)
);
COMMENT ON TABLE daily_adherence IS 'Fase 1. Resumen diario de adherencia (% comidas, agua, suplementos, entrenos). Los reportes nunca recorren checklist_entries.';
CREATE INDEX daily_adherence_open_idx ON daily_adherence (day) WHERE NOT is_closed;

-- #############################################################################
-- 8. ENTRENAMIENTO
-- #############################################################################

-- -----------------------------------------------------------------------------
-- Catálogo de grupos musculares (global)
-- -----------------------------------------------------------------------------
CREATE TABLE muscle_groups (
  id           uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  code         text NOT NULL UNIQUE,              -- 'chest','back','quadriceps'...
  name         text NOT NULL,
  body_region  text CHECK (body_region IN ('upper','lower','core','full_body')),
  sort_order   smallint NOT NULL DEFAULT 0
);
COMMENT ON TABLE muscle_groups IS 'Fase 2. Catálogo global de grupos musculares.';

-- -----------------------------------------------------------------------------
-- Ejercicios: organization_id NULL = biblioteca de la plataforma
-- -----------------------------------------------------------------------------
CREATE TABLE exercises (
  id                       uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  organization_id          uuid REFERENCES organizations(id),
  code                     text,                  -- solo la plataforma: llave estable de la semilla
  name                     text NOT NULL,
  search_text              text GENERATED ALWAYS AS (app.normalize_text(name)) STORED,
  primary_muscle_group_id  uuid REFERENCES muscle_groups(id),
  equipment                text,
  difficulty               text CHECK (difficulty IN ('beginner','intermediate','advanced')),
  instructions             text,
  video_url                text,                  -- sin uso: los videos van en exercise_media (D63)
  is_active                boolean NOT NULL DEFAULT true,
  created_by               uuid,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  CHECK (code IS NULL OR organization_id IS NULL)
);
COMMENT ON TABLE exercises IS 'Fase 2. Biblioteca de ejercicios con instrucciones. Los de la plataforma no se editan; cada organización agrega los suyos.';
CREATE UNIQUE INDEX exercises_platform_code_uq ON exercises (code) WHERE organization_id IS NULL;
CREATE INDEX exercises_search_idx ON exercises USING gin (search_text gin_trgm_ops);
-- La lista va por nombre sin tildes y se pagina por cursor; la plataforma y lo
-- propio se leen por separado, cada uno por su índice ya ordenado (como foods, D55).
CREATE INDEX exercises_list_platform_idx ON exercises (search_text, id) WHERE organization_id IS NULL;
CREATE INDEX exercises_list_org_idx ON exercises (organization_id, search_text, id) WHERE organization_id IS NOT NULL;

CREATE TABLE exercise_muscle_groups (
  exercise_id      uuid NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
  muscle_group_id  uuid NOT NULL REFERENCES muscle_groups(id),
  organization_id  uuid REFERENCES organizations(id),   -- el del ejercicio (NULL en la plataforma)
  is_primary       boolean NOT NULL DEFAULT false,
  PRIMARY KEY (exercise_id, muscle_group_id)
);
COMMENT ON TABLE exercise_muscle_groups IS 'Fase 2. Músculos que trabaja cada ejercicio, además del principal.';
CREATE INDEX exercise_muscle_groups_mg_idx ON exercise_muscle_groups (muscle_group_id);

-- Imágenes y videos. Una organización puede agregar los suyos a cualquier
-- ejercicio que ve, también a los de la plataforma; las demás no los ven.
CREATE TABLE exercise_media (
  id               uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  exercise_id      uuid NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
  organization_id  uuid REFERENCES organizations(id),
  kind             text NOT NULL CHECK (kind IN ('image','video','link')),
  file_id          uuid,                          -- imagen subida
  url              text,                          -- video de YouTube (normalizado)
  caption          text,
  sort_order       smallint NOT NULL DEFAULT 0,
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, file_id) REFERENCES files(organization_id, id),
  CHECK (file_id IS NOT NULL OR url IS NOT NULL)
);
COMMENT ON TABLE exercise_media IS 'Fase 2. Imágenes (archivo) y videos de YouTube de cada ejercicio, por organización.';
CREATE INDEX exercise_media_exercise_idx ON exercise_media (exercise_id, organization_id, sort_order);

-- -----------------------------------------------------------------------------
-- Rutinas: plantilla (sin cliente) o asignada al cliente
-- -----------------------------------------------------------------------------
CREATE TABLE training_routines (
  organization_id      uuid NOT NULL,
  id                   uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id            uuid,                       -- NULL = plantilla
  is_template          boolean NOT NULL DEFAULT false,
  name                 text NOT NULL,
  goal                 text,
  status               text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  version              integer NOT NULL DEFAULT 1,
  valid_from           date,
  valid_to             date,
  notes                text,
  based_on_routine_id  uuid,
  created_by           uuid,
  published_at         timestamptz,
  archived_at          timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  CHECK (is_template = (client_id IS NULL)),
  CHECK (NOT is_template OR status <> 'active'),
  CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from)
);
COMMENT ON TABLE training_routines IS 'Fase 2. Rutina asignada o plantilla. Publicada no se edita: se crea una versión nueva. El cliente solo ve la vigente.';
CREATE UNIQUE INDEX training_routines_one_active_uq ON training_routines (organization_id, client_id) WHERE status = 'active';
CREATE INDEX training_routines_client_idx ON training_routines (organization_id, client_id, created_at DESC) WHERE client_id IS NOT NULL;
CREATE INDEX training_routines_templates_idx ON training_routines (organization_id, name) WHERE is_template;

CREATE TABLE routine_sessions (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  routine_id       uuid NOT NULL,
  name             text NOT NULL,                 -- "Día A · Pierna"
  days_of_week     smallint NOT NULL DEFAULT 0 CHECK (days_of_week BETWEEN 0 AND 127),  -- 0 = libre
  scheduled_time   time,
  focus            text,
  sort_order       smallint NOT NULL DEFAULT 0,
  notes            text,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, routine_id) REFERENCES training_routines(organization_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE routine_sessions IS 'Fase 2. Días o sesiones de la rutina; days_of_week es una máscara (lunes = bit 1), 0 = sesión libre.';
CREATE INDEX routine_sessions_routine_idx ON routine_sessions (organization_id, routine_id, sort_order);

CREATE TABLE routine_exercises (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  session_id       uuid NOT NULL,
  exercise_id      uuid NOT NULL REFERENCES exercises(id),
  sort_order       smallint NOT NULL DEFAULT 0,
  block_label      text,                          -- 'A1','A2' para superseries
  sets             smallint,
  reps             text,                          -- '8-12', '30 s'
  load             text,                          -- '20 kg', 'RPE 8'
  rest_seconds     smallint,
  tempo            text,
  effort           text,                          -- 'RPE 8', 'RIR 2' (D162)
  duration         text,                          -- '30 s', '20 min' (D162)
  distance         text,                          -- '400 m', '5 km' (D162)
  notes            text,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, session_id) REFERENCES routine_sessions(organization_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE routine_exercises IS 'Fase 2. Ejercicios de cada sesión con series, repeticiones y descanso.';
CREATE INDEX routine_exercises_session_idx ON routine_exercises (organization_id, session_id, sort_order);
CREATE INDEX routine_exercises_exercise_idx ON routine_exercises (exercise_id);

CREATE TABLE routine_editor_settings (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  membership_id    uuid NOT NULL,
  exercise_fields  text[] NOT NULL,               -- campos que ve en las tarjetas del editor
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, membership_id),
  FOREIGN KEY (organization_id, membership_id) REFERENCES memberships(organization_id, id) ON DELETE CASCADE,
  CHECK (exercise_fields <@ ARRAY['sets','reps','restSeconds','blockLabel','load','tempo','effort','duration','distance','notes']::text[])
);
COMMENT ON TABLE routine_editor_settings IS 'Fase 2. Campos de los ejercicios que cada persona del equipo ve en el editor de rutinas (D162). Sin fila, los de siempre.';

-- -----------------------------------------------------------------------------
-- Registro de lo hecho
-- -----------------------------------------------------------------------------
CREATE TABLE workout_logs (
  organization_id   uuid NOT NULL,
  id                uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id         uuid NOT NULL,
  routine_id        uuid NOT NULL,
  session_id        uuid NOT NULL,
  performed_on      date NOT NULL,
  status            text NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','partial','skipped')),
  perceived_effort  smallint CHECK (perceived_effort BETWEEN 1 AND 10),
  rating            smallint CHECK (rating BETWEEN 1 AND 5),   -- cómo le fue
  comment           text,
  duration_min      smallint CHECK (duration_min BETWEEN 1 AND 600),
  completed_at      timestamptz,
  recorded_by       uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, client_id, session_id, performed_on),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, routine_id) REFERENCES training_routines(organization_id, id),
  FOREIGN KEY (organization_id, session_id) REFERENCES routine_sessions(organization_id, id)
);
COMMENT ON TABLE workout_logs IS 'Fase 2. Sesión de entrenamiento hecha por el cliente, con su esfuerzo, evaluación y comentario.';
CREATE INDEX workout_logs_client_idx ON workout_logs (organization_id, client_id, performed_on DESC);

CREATE TABLE workout_log_exercises (
  organization_id      uuid NOT NULL,
  workout_log_id       uuid NOT NULL,
  routine_exercise_id  uuid NOT NULL,
  completed            boolean NOT NULL DEFAULT true,
  sets_done            jsonb NOT NULL DEFAULT '[]',   -- [{"reps":10,"loadKg":40}]
  note                 text,
  PRIMARY KEY (organization_id, workout_log_id, routine_exercise_id),
  FOREIGN KEY (organization_id, workout_log_id) REFERENCES workout_logs(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, routine_exercise_id) REFERENCES routine_exercises(organization_id, id)
);
COMMENT ON TABLE workout_log_exercises IS 'Fase 2. Checklist de ejercicios de una sesión hecha, con las series que hizo.';

-- #############################################################################
-- 9. CUESTIONARIO SEMANAL
-- #############################################################################

-- Ver la migración 0008 y las decisiones D70 a D76.
CREATE TABLE questionnaire_templates (
  id                  uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  organization_id     uuid REFERENCES organizations(id),
  code                text,                          -- solo la plataforma: llave estable de la semilla
  family_id           uuid NOT NULL,                 -- id de la versión 1; lo comparten todas las versiones
  kind                text NOT NULL DEFAULT 'weekly_checkin' CHECK (kind IN ('weekly_checkin','intake','custom')),
  name                text NOT NULL,
  description         text,
  version             int NOT NULL DEFAULT 1,
  status              text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','retired')),
  parent_template_id  uuid REFERENCES questionnaire_templates(id),
  created_by          uuid,
  published_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (code IS NULL OR organization_id IS NULL)
);
COMMENT ON TABLE questionnaire_templates IS 'Fase 2. Plantillas de cuestionario versionadas: editar una publicada crea versión nueva, así las respuestas viejas siguen comparables.';
CREATE UNIQUE INDEX questionnaire_templates_platform_code_uq ON questionnaire_templates (code) WHERE organization_id IS NULL;
CREATE UNIQUE INDEX questionnaire_templates_one_published_uq ON questionnaire_templates (family_id) WHERE status = 'published';
CREATE UNIQUE INDEX questionnaire_templates_one_draft_uq ON questionnaire_templates (family_id) WHERE status = 'draft';
CREATE INDEX questionnaire_templates_org_idx ON questionnaire_templates (organization_id, kind, status);

CREATE TABLE questionnaire_questions (
  id               uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  template_id      uuid NOT NULL REFERENCES questionnaire_templates(id) ON DELETE CASCADE,
  organization_id  uuid REFERENCES organizations(id),   -- el de la plantilla (NULL en la plataforma)
  key              text NOT NULL,                 -- estable entre versiones: 'energy','sleep_quality','plan_adherence'
  prompt           text NOT NULL,
  question_type    text NOT NULL CHECK (question_type IN ('scale','number','text','long_text','yes_no',
                   'single_choice','multiple_choice')),
  scale_min        smallint,
  scale_max        smallint,
  options          jsonb,
  is_required      boolean NOT NULL DEFAULT false,
  sort_order       smallint NOT NULL DEFAULT 0,
  UNIQUE (template_id, key),
  CHECK (question_type <> 'scale' OR (scale_min IS NOT NULL AND scale_max IS NOT NULL AND scale_min < scale_max))
);
COMMENT ON TABLE questionnaire_questions IS 'Fase 2. Preguntas de la plantilla (escala 1 a 10, texto libre, opciones).';
CREATE INDEX questionnaire_questions_template_idx ON questionnaire_questions (template_id, sort_order);

-- -----------------------------------------------------------------------------
-- Horario de cada cliente
-- -----------------------------------------------------------------------------
CREATE TABLE client_questionnaire_schedules (
  organization_id        uuid NOT NULL,
  id                     uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id              uuid NOT NULL,
  template_id            uuid NOT NULL REFERENCES questionnaire_templates(id),
  day_of_week            smallint NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),   -- 1 = lunes, 7 = domingo
  send_time              time NOT NULL DEFAULT '08:00',
  every_n_weeks          smallint NOT NULL DEFAULT 1 CHECK (every_n_weeks BETWEEN 1 AND 8),
  response_window_hours  int NOT NULL DEFAULT 48 CHECK (response_window_hours BETWEEN 1 AND 336),
  starts_on              date NOT NULL,
  is_active              boolean NOT NULL DEFAULT true,
  next_send_at           timestamptz,
  created_by             uuid,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, client_id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id)
);
COMMENT ON TABLE client_questionnaire_schedules IS 'Fase 2. Día, hora, frecuencia y plazo del cuestionario de cada cliente (uno por cliente).';
CREATE INDEX client_questionnaire_schedules_due_idx ON client_questionnaire_schedules (next_send_at) WHERE is_active;
CREATE INDEX client_questionnaire_schedules_template_idx ON client_questionnaire_schedules (organization_id, template_id);

-- -----------------------------------------------------------------------------
-- Respuestas: una por cliente y semana
-- -----------------------------------------------------------------------------
CREATE TABLE questionnaire_responses (
  organization_id     uuid NOT NULL,
  id                  uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id           uuid NOT NULL,
  template_id         uuid NOT NULL REFERENCES questionnaire_templates(id),
  schedule_id         uuid,
  period_start        date NOT NULL,              -- lunes de la semana evaluada
  sent_at             timestamptz NOT NULL DEFAULT now(),
  due_at              timestamptz NOT NULL,
  submitted_at        timestamptz,
  status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','submitted','expired')),
  reviewed_by         uuid,
  reviewed_at         timestamptz,
  professional_notes  text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, client_id, period_start),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  CHECK (extract(isodow FROM period_start) = 1),
  CHECK (due_at > sent_at),
  CHECK ((status = 'submitted') = (submitted_at IS NOT NULL))
);
COMMENT ON TABLE questionnaire_responses IS 'Fase 2. Un cuestionario enviado a un cliente para una semana.';
CREATE INDEX questionnaire_responses_client_idx ON questionnaire_responses (organization_id, client_id, period_start DESC);
CREATE INDEX questionnaire_responses_to_review_idx ON questionnaire_responses (organization_id, submitted_at DESC, id DESC)
  WHERE status = 'submitted' AND reviewed_at IS NULL;
CREATE INDEX questionnaire_responses_due_idx ON questionnaire_responses (due_at) WHERE status = 'pending';

CREATE TABLE questionnaire_answers (
  organization_id  uuid NOT NULL,
  response_id      uuid NOT NULL,
  question_id      uuid NOT NULL REFERENCES questionnaire_questions(id),
  client_id        uuid NOT NULL,                 -- copias para comparar semanas sin JOIN
  question_key     text NOT NULL,
  period_start     date NOT NULL,
  value_number     numeric,
  value_text       text,
  value_json       jsonb,
  PRIMARY KEY (organization_id, response_id, question_id),
  FOREIGN KEY (organization_id, response_id) REFERENCES questionnaire_responses(organization_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE questionnaire_answers IS 'Fase 2. Respuestas. El índice por pregunta permite graficar "energía" o "sueño" semana a semana.';
CREATE INDEX questionnaire_answers_series_idx
  ON questionnaire_answers (organization_id, client_id, question_key, period_start DESC) INCLUDE (value_number);

-- #############################################################################
-- 10. NOTIFICACIONES Y RECORDATORIOS
-- #############################################################################

CREATE TABLE push_subscriptions (
  id               uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint         text NOT NULL UNIQUE,
  p256dh           text NOT NULL,
  auth_secret      text NOT NULL,
  user_agent       text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  last_success_at  timestamptz,
  failure_count    smallint NOT NULL DEFAULT 0,
  revoked_at       timestamptz
);
COMMENT ON TABLE push_subscriptions IS 'Fase 2. Dispositivos con push web (PWA). En iPhone requiere la app instalada en la pantalla de inicio.';
CREATE INDEX push_subscriptions_user_idx ON push_subscriptions (user_id) WHERE revoked_at IS NULL;

CREATE TABLE notification_preferences (
  organization_id  uuid NOT NULL REFERENCES organizations(id),
  user_id          uuid NOT NULL REFERENCES users(id),
  channel          text NOT NULL CHECK (channel IN ('push','email','in_app')),
  category         text NOT NULL CHECK (category IN ('reminders','questionnaires','messages','plans','appointments','system')),
  enabled          boolean NOT NULL DEFAULT true,
  quiet_start      time,
  quiet_end        time,
  PRIMARY KEY (organization_id, user_id, channel, category)
);
COMMENT ON TABLE notification_preferences IS 'Fase 2. Qué avisos quiere cada usuario y por qué canal. Sin fila, vale lo de DEFAULT_NOTIFICATION_PREFERENCES. Horas de silencio: columnas reservadas, sin uso todavía.';

CREATE TABLE reminder_rules (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id        uuid NOT NULL,
  item_type        text NOT NULL CHECK (item_type IN ('meal','water','supplement','workout','questionnaire','custom')),
  ref_id           uuid,
  title            text NOT NULL,
  time_of_day      time NOT NULL,
  days_of_week     smallint NOT NULL DEFAULT 127 CHECK (days_of_week BETWEEN 1 AND 127),
  grace_minutes    smallint NOT NULL DEFAULT 0 CHECK (grace_minutes BETWEEN 0 AND 240),  -- avisa si sigue pendiente X min después
  channels         text[] NOT NULL DEFAULT '{push}',
  source           text NOT NULL DEFAULT 'plan' CHECK (source IN ('plan','manual')),
  is_active        boolean NOT NULL DEFAULT true,
  next_fire_at     timestamptz,                   -- el trabajador solo mira las que vencen
  last_fired_at    timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  CHECK (source = 'manual' OR ref_id IS NOT NULL)
);
COMMENT ON TABLE reminder_rules IS 'Fase 2. Recordatorios por cliente. Los del plan y la rutina vigentes se generan al publicar; los demás los crea el cliente o el equipo.';
CREATE INDEX reminder_rules_due_idx ON reminder_rules (next_fire_at) WHERE is_active;
CREATE INDEX reminder_rules_client_idx ON reminder_rules (organization_id, client_id, time_of_day);

CREATE TABLE notifications (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  created_at       timestamptz NOT NULL DEFAULT now(),
  user_id          uuid NOT NULL,
  client_id        uuid,
  category         text NOT NULL CHECK (category IN ('reminders','questionnaires','messages','plans','appointments','system')),
  title            text NOT NULL,
  body             text,
  data             jsonb NOT NULL DEFAULT '{}',   -- {"url": "/portal/checklist"}
  channel          text NOT NULL CHECK (channel IN ('push','email','in_app')),  -- por dónde salió (D80)
  status           text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','read','cancelled')),
  dedupe_key       text,                          -- evita avisar dos veces lo mismo
  scheduled_for    timestamptz NOT NULL DEFAULT now(),  -- también es la reserva mientras se manda (D81)
  attempts         smallint NOT NULL DEFAULT 0,
  sent_at          timestamptz,
  read_at          timestamptz,
  error            text,
  PRIMARY KEY (organization_id, created_at, id)
) PARTITION BY RANGE (created_at);
COMMENT ON TABLE notifications IS 'Fase 2. Avisos: la bandeja de cada persona y la cola de envío por push o correo (una fila por aviso). Particionada por mes.';
CREATE INDEX notifications_inbox_idx ON notifications (organization_id, user_id, created_at DESC, id DESC);
CREATE INDEX notifications_unread_idx ON notifications (organization_id, user_id) WHERE read_at IS NULL;
CREATE INDEX notifications_dedupe_idx ON notifications (organization_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX notifications_queue_idx ON notifications (scheduled_for) WHERE status = 'queued';

-- #############################################################################
-- 11. CITAS, RECURSOS EDUCATIVOS Y DERECHOS SOBRE LOS DATOS
-- #############################################################################

CREATE TABLE services (
  organization_id  uuid NOT NULL REFERENCES organizations(id),
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  name             text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  description      text,
  specialty_code   text REFERENCES specialties(code),
  duration_min     smallint CHECK (duration_min BETWEEN 10 AND 480),
  price            numeric(12,2) CHECK (price >= 0),
  currency         char(3),
  is_visible       boolean NOT NULL DEFAULT true,
  sort_order       smallint NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id)
);
COMMENT ON TABLE services IS 'Fase 2. Servicios que ofrece la organización (consulta inicial, control, plan de entrenamiento).';

CREATE TABLE leads (
  organization_id      uuid NOT NULL REFERENCES organizations(id),
  id                   uuid NOT NULL DEFAULT app.uuid_v7(),
  full_name            text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 1 AND 120),
  email                citext,
  phone                text CHECK (length(phone) <= 40),
  message              text CHECK (length(message) <= 1000),
  service_id           uuid,
  source               text NOT NULL DEFAULT 'public_site' CHECK (source IN ('public_site','whatsapp','referral','other')),
  status               text NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','converted','discarded')),
  consent_contact      boolean NOT NULL DEFAULT false,
  converted_client_id  uuid,
  handled_by           uuid,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, service_id) REFERENCES services(organization_id, id),
  FOREIGN KEY (organization_id, converted_client_id) REFERENCES clients(organization_id, id),
  CHECK (email IS NOT NULL OR phone IS NOT NULL),
  CHECK (status <> 'converted' OR converted_client_id IS NOT NULL)
);
COMMENT ON TABLE leads IS 'Fase 3. Solicitudes de información desde el sitio público.';
CREATE INDEX leads_status_idx ON leads (organization_id, status, created_at DESC, id DESC);
CREATE INDEX leads_created_idx ON leads (organization_id, created_at DESC, id DESC);

CREATE TABLE membership_availability (
  organization_id  uuid NOT NULL,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  membership_id    uuid NOT NULL,
  day_of_week      smallint NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  start_time       time NOT NULL,
  end_time         time NOT NULL CHECK (end_time > start_time),
  slot_minutes     smallint NOT NULL DEFAULT 30 CHECK (slot_minutes BETWEEN 10 AND 240),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, membership_id) REFERENCES memberships(organization_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE membership_availability IS 'Fase 2. Horario de atención de cada profesional para ofrecer citas (horas en la zona de la organización; día 1 = lunes).';
CREATE INDEX membership_availability_member_idx ON membership_availability (organization_id, membership_id, day_of_week);

CREATE TABLE membership_booking_settings (
  organization_id      uuid NOT NULL,
  id                   uuid NOT NULL DEFAULT app.uuid_v7(),
  membership_id        uuid NOT NULL,
  appointment_minutes  smallint CHECK (appointment_minutes BETWEEN 10 AND 240),
  lunch_start          time,
  lunch_end            time,
  min_notice_minutes   smallint CHECK (min_notice_minutes BETWEEN 0 AND 10080),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, membership_id),
  FOREIGN KEY (organization_id, membership_id) REFERENCES memberships(organization_id, id) ON DELETE CASCADE,
  CHECK ((lunch_start IS NULL) = (lunch_end IS NULL)),
  CHECK (lunch_end > lunch_start)
);
COMMENT ON TABLE membership_booking_settings IS 'Fase 2. Duración de cada cita y hora de almuerzo de cada profesional (horas en la zona de la organización).';

CREATE TABLE appointments (
  organization_id   uuid NOT NULL,
  id                uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id         uuid NOT NULL,
  membership_id     uuid NOT NULL,
  service_id        uuid,
  starts_at         timestamptz NOT NULL,
  ends_at           timestamptz NOT NULL,
  status            text NOT NULL DEFAULT 'requested'
                    CHECK (status IN ('requested','confirmed','cancelled','completed','no_show')),
  mode              text NOT NULL DEFAULT 'in_person' CHECK (mode IN ('in_person','online')),
  location          text,
  meeting_url       text,
  notes             text,
  cancelled_reason  text,
  cancelled_by      uuid,
  reminded_at       timestamptz,
  created_by        uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, membership_id) REFERENCES memberships(organization_id, id),
  FOREIGN KEY (organization_id, service_id) REFERENCES services(organization_id, id),
  CHECK (ends_at > starts_at AND ends_at - starts_at <= interval '8 hours'),
  -- Un profesional no puede tener dos citas confirmadas que se traslapen.
  CONSTRAINT appointments_no_overlap EXCLUDE USING gist (
    organization_id WITH =, membership_id WITH =, tstzrange(starts_at, ends_at) WITH &&
  ) WHERE (status = 'confirmed')
);
COMMENT ON TABLE appointments IS 'Fase 2. Citas. El cliente las solicita desde el portal y el equipo las confirma; el visitante del sitio público llega en la fase 3.';
CREATE INDEX appointments_member_idx ON appointments (organization_id, membership_id, starts_at);
CREATE INDEX appointments_client_idx ON appointments (organization_id, client_id, starts_at DESC, id DESC);
-- Para el trabajador: citas confirmadas que todavía no tienen recordatorio.
CREATE INDEX appointments_remind_idx ON appointments (starts_at) WHERE status = 'confirmed' AND reminded_at IS NULL;
-- Fase 3: el visitante del sitio público (leads) pedirá citas; se agrega lead_id entonces (D87).

ALTER TABLE consultations
  ADD FOREIGN KEY (organization_id, appointment_id) REFERENCES appointments(organization_id, id);
-- Una cita tiene a lo sumo una consulta: la que se inició desde ella (D157).
CREATE UNIQUE INDEX consultations_appointment_uq ON consultations (organization_id, appointment_id) WHERE appointment_id IS NOT NULL;

CREATE TABLE learning_resources (
  id               uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  organization_id  uuid REFERENCES organizations(id),   -- NULL = de la plataforma
  code             text,                                 -- solo la plataforma: llave estable de la semilla
  based_on_id      uuid REFERENCES learning_resources(id),
  category         text NOT NULL CHECK (category IN ('food_weighing','portion_guide','hydration','training','general')),
  title            text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  summary          text CHECK (length(summary) <= 300),
  body_md          text NOT NULL CHECK (length(body_md) BETWEEN 1 AND 20000),
  is_published     boolean NOT NULL DEFAULT false,
  sort_order       smallint NOT NULL DEFAULT 0,
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (code IS NULL OR organization_id IS NULL),
  CHECK (based_on_id IS NULL OR organization_id IS NOT NULL)
);
COMMENT ON TABLE learning_resources IS 'Fase 2. Guías para el cliente: pesar alimentos en gramos, medir porciones con tazas, medidas caseras y la mano, agua. Texto con formato sencillo e ilustraciones de la plataforma.';
CREATE UNIQUE INDEX learning_resources_platform_code_uq ON learning_resources (code) WHERE organization_id IS NULL;
CREATE UNIQUE INDEX learning_resources_copy_uq ON learning_resources (organization_id, based_on_id) WHERE based_on_id IS NOT NULL;
CREATE INDEX learning_resources_org_idx ON learning_resources (organization_id, sort_order) WHERE organization_id IS NOT NULL;

CREATE TABLE data_export_requests (
  organization_id  uuid NOT NULL REFERENCES organizations(id),
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  scope            text NOT NULL DEFAULT 'client' CHECK (scope IN ('organization','client')),
  client_id        uuid,
  requested_by     uuid REFERENCES users(id),
  requested_from   text NOT NULL CHECK (requested_from IN ('portal','team')),
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','ready','failed','expired')),
  attempts         smallint NOT NULL DEFAULT 0,
  file_id          uuid,
  size_bytes       bigint,
  error            text,
  expires_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  started_at       timestamptz,
  completed_at     timestamptz,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, file_id) REFERENCES files(organization_id, id),
  CHECK (scope <> 'client' OR client_id IS NOT NULL)
);
COMMENT ON TABLE data_export_requests IS 'Fase 2. Exportación de datos: de un cliente (derecho de acceso y portabilidad) o, más adelante, de toda la organización (al cancelar).';
CREATE INDEX data_export_requests_client_idx ON data_export_requests (organization_id, client_id, created_at DESC);
-- El trabajador toma las pendientes (y las que quedaron a medias) de todas las organizaciones.
CREATE INDEX data_export_requests_queue_idx ON data_export_requests (created_at) WHERE status IN ('pending','processing');
CREATE INDEX data_export_requests_expire_idx ON data_export_requests (expires_at) WHERE status = 'ready';

CREATE TABLE data_subject_requests (
  organization_id  uuid NOT NULL REFERENCES organizations(id),
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id        uuid NOT NULL,
  request_type     text NOT NULL CHECK (request_type IN ('access','rectification','deletion','portability','consent_revocation')),
  status           text NOT NULL DEFAULT 'received' CHECK (status IN ('received','in_progress','resolved','rejected')),
  channel          text NOT NULL CHECK (channel IN ('portal','team')),
  details          text CHECK (length(details) <= 2000),
  received_at      timestamptz NOT NULL DEFAULT now(),
  due_on           date NOT NULL,
  created_by       uuid REFERENCES users(id),
  resolved_at      timestamptz,
  resolved_by      uuid REFERENCES users(id),
  resolution_notes text CHECK (length(resolution_notes) <= 2000),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  CHECK ((status IN ('resolved','rejected')) = (resolved_at IS NOT NULL))
);
COMMENT ON TABLE data_subject_requests IS 'Fase 2. Solicitudes del cliente sobre sus datos (acceso, rectificación, supresión, portabilidad, retiro del consentimiento) con fecha límite de respuesta.';
CREATE INDEX data_subject_requests_open_idx ON data_subject_requests (organization_id, due_on, id) WHERE status IN ('received','in_progress');
CREATE INDEX data_subject_requests_client_idx ON data_subject_requests (organization_id, client_id, received_at DESC);
CREATE INDEX data_subject_requests_closed_idx ON data_subject_requests (organization_id, received_at DESC, id DESC) WHERE status IN ('resolved','rejected');

-- #############################################################################
-- 12. FASE 3: fotos, reportes de equipos, chat, sitio público, IA, cobro
-- #############################################################################

CREATE TABLE progress_photos (
  organization_id    uuid NOT NULL,
  id                 uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id          uuid NOT NULL,
  file_id            uuid NOT NULL,
  taken_on           date NOT NULL,
  pose               text CHECK (pose IN ('front','side','back','other')),
  notes              text CHECK (length(notes) <= 500),
  uploaded_by        uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  deleted_at         timestamptz,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, file_id) REFERENCES files(organization_id, id)
);
COMMENT ON TABLE progress_photos IS 'Fase 3. Fotos de progreso. Solo visibles con consentimiento vigente de tipo progress_photos y permiso photos.read.';
CREATE INDEX progress_photos_client_idx ON progress_photos (organization_id, client_id, taken_on DESC, id DESC) WHERE deleted_at IS NULL;

CREATE TABLE device_report_formats (
  id               uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  organization_id  uuid REFERENCES organizations(id),
  code             text NOT NULL,                 -- 'inbody_sheet', 'lookinbody_csv'
  vendor           text NOT NULL,                 -- 'InBody'
  model            text NOT NULL,                 -- '270', '570'
  parser_key       text NOT NULL,                 -- lector implementado en código
  parser_version   int NOT NULL DEFAULT 1,
  field_mapping    jsonb NOT NULL DEFAULT '{}',   -- campo del PDF -> metric_definitions.code
  is_active        boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE device_report_formats IS 'Fase 3. Formatos de reportes de equipos soportados. Un formato nuevo = un lector en código + una fila aquí.';
CREATE UNIQUE INDEX device_report_formats_code_uq
  ON device_report_formats (coalesce(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), code);

CREATE TABLE device_reports (
  organization_id         uuid NOT NULL,
  id                      uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id               uuid NOT NULL,
  file_id                 uuid NOT NULL,
  format_id               uuid REFERENCES device_report_formats(id),
  status                  text NOT NULL DEFAULT 'needs_review'
                          CHECK (status IN ('uploaded','parsing','needs_review','confirmed','failed','discarded')),
  extracted               jsonb,                  -- lo que leyó el lector, antes de confirmar
  measured_at             timestamptz,
  measurement_session_id  uuid,
  error                   text,
  uploaded_by             uuid,
  reviewed_by             uuid,
  created_at              timestamptz NOT NULL DEFAULT now(),
  confirmed_at            timestamptz,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, file_id) REFERENCES files(organization_id, id),
  FOREIGN KEY (organization_id, measurement_session_id) REFERENCES measurement_sessions(organization_id, id),
  CHECK (status <> 'confirmed' OR measurement_session_id IS NOT NULL)
);
COMMENT ON TABLE device_reports IS 'Fase 3. PDF de InBody u otro equipo. El profesional revisa lo extraído antes de que entre al expediente.';
CREATE INDEX device_reports_client_idx ON device_reports (organization_id, client_id, created_at DESC, id DESC);
ALTER TABLE measurement_sessions
  ADD FOREIGN KEY (organization_id, device_report_id) REFERENCES device_reports(organization_id, id);

ALTER TABLE measurement_sessions
  ADD FOREIGN KEY (organization_id, device_report_id) REFERENCES device_reports(organization_id, id);

CREATE TABLE conversations (
  organization_id   uuid NOT NULL,
  id                uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id         uuid NOT NULL,
  status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  last_message_at   timestamptz,
  last_message_by   uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, client_id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id)
);
COMMENT ON TABLE conversations IS 'Fase 3. Un canal por cliente con su equipo de profesionales.';
CREATE INDEX conversations_recent_idx ON conversations (organization_id, last_message_at DESC, id DESC) WHERE last_message_at IS NOT NULL;

CREATE TABLE conversation_participants (
  organization_id  uuid NOT NULL,
  conversation_id  uuid NOT NULL,
  user_id          uuid NOT NULL REFERENCES users(id),
  role             text NOT NULL CHECK (role IN ('client','professional')),
  last_read_at     timestamptz,
  muted            boolean NOT NULL DEFAULT false,
  PRIMARY KEY (organization_id, conversation_id, user_id),
  FOREIGN KEY (organization_id, conversation_id) REFERENCES conversations(organization_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE conversation_participants IS 'Fase 3. Quién participa en cada conversación y hasta dónde leyó.';
CREATE INDEX conversation_participants_user_idx ON conversation_participants (organization_id, user_id);

CREATE TABLE messages (
  organization_id      uuid NOT NULL,
  id                   uuid NOT NULL DEFAULT app.uuid_v7(),
  created_at           timestamptz NOT NULL DEFAULT now(),
  conversation_id      uuid NOT NULL,
  client_id            uuid NOT NULL,
  sender_user_id       uuid NOT NULL,
  body                 text CHECK (length(body) <= 4000),
  attachment_file_ids  uuid[] NOT NULL DEFAULT '{}',
  edited_at            timestamptz,
  deleted_at           timestamptz,
  PRIMARY KEY (organization_id, created_at, id)
) PARTITION BY RANGE (created_at);
COMMENT ON TABLE messages IS 'Fase 3. Mensajes del chat. Particionada por mes; se pagina por fecha (keyset), nunca con OFFSET.';
CREATE INDEX messages_conversation_idx ON messages (organization_id, conversation_id, created_at DESC, id DESC);

CREATE TABLE public_sites (
  organization_id  uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  is_published     boolean NOT NULL DEFAULT false,
  headline         text CHECK (length(headline) <= 160),
  about_md         text CHECK (length(about_md) <= 4000),
  contact_email    citext,
  contact_phone    text CHECK (length(contact_phone) <= 40),
  whatsapp         text CHECK (length(whatsapp) <= 40),
  address          text CHECK (length(address) <= 300),
  social_links     jsonb NOT NULL DEFAULT '{}',
  sections         jsonb NOT NULL DEFAULT '["services","contact_form"]',
  seo              jsonb NOT NULL DEFAULT '{}',
  published_at     timestamptz,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  updated_by       uuid
);
COMMENT ON TABLE public_sites IS 'Fase 3. Página pública de presentación de la organización.';

CREATE TABLE ai_requests (
  organization_id  uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  created_at       timestamptz NOT NULL DEFAULT now(),
  user_id          uuid,
  client_id        uuid,
  feature          text NOT NULL CHECK (feature IN ('record_summary','restriction_check','progress_summary','plan_assist')),
  provider         text NOT NULL,
  model            text NOT NULL,
  input_tokens     int,
  output_tokens    int,
  cost_usd         numeric(10,6),
  latency_ms       int,
  status           text NOT NULL CHECK (status IN ('ok','error','blocked_no_consent','blocked_limit','refused')),
  error            text CHECK (char_length(error) <= 300),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id)
);
COMMENT ON TABLE ai_requests IS 'Fase 3. Uso de IA por organización: costo, límites del plan y trazabilidad. No guarda el contenido enviado.';
CREATE INDEX ai_requests_org_idx ON ai_requests (organization_id, created_at DESC);

CREATE TABLE ai_summaries (
  organization_id  uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  client_id        uuid NOT NULL,
  feature          text NOT NULL CHECK (feature IN ('record_summary','restriction_check','progress_summary','plan_assist')),
  status           text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','reviewed','discarded')),
  period_from      date,
  period_to        date,
  generated_md     text NOT NULL CHECK (char_length(generated_md) <= 12000),
  content_md       text NOT NULL CHECK (char_length(content_md) BETWEEN 1 AND 12000),
  source_refs      jsonb NOT NULL DEFAULT '[]',   -- de qué partes salió (trazabilidad)
  ai_request_id    uuid NOT NULL,
  model            text NOT NULL,
  created_by       uuid,
  reviewed_by      uuid,
  reviewed_at      timestamptz,
  discarded_by     uuid,
  discarded_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, ai_request_id) REFERENCES ai_requests(organization_id, id),
  CHECK (status <> 'reviewed' OR reviewed_at IS NOT NULL),
  CHECK (status <> 'discarded' OR discarded_at IS NOT NULL)
);
COMMENT ON TABLE ai_summaries IS 'Fase 3. Resúmenes de apoyo generados por IA. Son borradores que el profesional revisa; no diagnostican.';
CREATE INDEX ai_summaries_client_idx ON ai_summaries (organization_id, client_id, created_at DESC, id DESC);

-- Consecutivo de facturas de la plataforma (SN-2026-000001). Es uno solo para
-- todas las organizaciones porque la factura la emite el proveedor.
CREATE SEQUENCE invoice_number_seq;

CREATE TABLE invoices (
  organization_id  uuid NOT NULL REFERENCES organizations(id),
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  subscription_id  uuid NOT NULL,
  plan_id          uuid NOT NULL REFERENCES plans(id),
  number           text NOT NULL UNIQUE,
  period_start     date NOT NULL,
  period_end       date NOT NULL CHECK (period_end >= period_start),
  amount           numeric(12,2) NOT NULL CHECK (amount >= 0),
  currency         char(3) NOT NULL,
  status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open','paid','overdue','void')),
  due_date         date NOT NULL,
  issued_at        timestamptz NOT NULL DEFAULT now(),
  paid_at          timestamptz,
  voided_at        timestamptz,
  external_ref     text,                          -- comprobante electrónico de Hacienda o referencia de la pasarela
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, subscription_id) REFERENCES subscriptions(organization_id, id),
  CHECK (status <> 'paid' OR paid_at IS NOT NULL),
  CHECK (status <> 'void' OR voided_at IS NOT NULL)
);
COMMENT ON TABLE invoices IS 'Fase 3. Sin uso desde D139 (el cobro se lleva fuera del sistema). Se conserva la historia.';
-- El trabajador busca las que vencen y las que llevan días vencidas sin recorrer las pagadas.
CREATE INDEX invoices_due_idx ON invoices (due_date) WHERE status IN ('open','overdue');
-- Lista del dueño: las más recientes primero.
CREATE INDEX invoices_org_idx ON invoices (organization_id, period_start DESC, id DESC);
-- Una sola factura vigente por período: la renovación no se crea dos veces.
CREATE UNIQUE INDEX invoices_one_per_period_uq ON invoices (organization_id, subscription_id, period_start)
  WHERE status <> 'void';


CREATE TABLE payments (
  organization_id   uuid NOT NULL,
  id                uuid NOT NULL DEFAULT app.uuid_v7(),
  invoice_id        uuid NOT NULL,
  amount            numeric(12,2) NOT NULL CHECK (amount > 0),
  currency          char(3) NOT NULL,
  method            text NOT NULL CHECK (method IN ('sinpe','bank_transfer','card','cash','other')),
  gateway           text NOT NULL DEFAULT 'manual',
  paid_on           date NOT NULL,
  reference         text NOT NULL CHECK (char_length(reference) BETWEEN 1 AND 120),
  status            text NOT NULL DEFAULT 'reported' CHECK (status IN ('reported','confirmed','rejected')),
  reported_by       uuid REFERENCES users(id),
  reviewed_at       timestamptz,
  rejection_reason  text CHECK (char_length(rejection_reason) <= 300),
  created_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, invoice_id) REFERENCES invoices(organization_id, id),
  CHECK (status = 'reported' OR reviewed_at IS NOT NULL),
  CHECK (status <> 'rejected' OR rejection_reason IS NOT NULL)
);
COMMENT ON TABLE payments IS 'Fase 3. Sin uso desde D139 (el cobro se lleva fuera del sistema). Se conserva la historia.';
CREATE INDEX payments_invoice_idx ON payments (organization_id, invoice_id, created_at);
-- Lista del proveedor: pagos por revisar, del más viejo al más nuevo.
CREATE INDEX payments_reported_idx ON payments (created_at) WHERE status = 'reported';

CREATE TRIGGER payments_audit AFTER INSERT OR UPDATE OR DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION app.audit_row_change();
CREATE TRIGGER invoices_audit AFTER INSERT OR UPDATE OR DELETE ON invoices
  FOR EACH ROW EXECUTE FUNCTION app.audit_row_change();

-- #############################################################################
-- 13. AUDITORÍA (bitácora de cambios y accesos)
-- #############################################################################

CREATE TABLE audit_log (
  organization_id  uuid,                          -- NULL = evento de plataforma
  id               uuid NOT NULL DEFAULT app.uuid_v7(),
  occurred_at      timestamptz NOT NULL DEFAULT now(),
  actor_user_id    uuid,
  actor_type       text NOT NULL DEFAULT 'user' CHECK (actor_type IN ('user','client','platform','system')),
  action           text NOT NULL CHECK (action IN ('insert','update','delete','read','export','login',
                   'login_failed','permission_change','consent_change')),
  entity_type      text NOT NULL,
  entity_id        uuid,
  client_id        uuid,                          -- de quién es el dato tocado
  changes          jsonb,                         -- {"campo":[antes, después]}
  ip               inet,
  user_agent       text,
  request_id       uuid,
  PRIMARY KEY (occurred_at, id)
) PARTITION BY RANGE (occurred_at);
COMMENT ON TABLE audit_log IS 'Fase 1. Bitácora de solo inserción: quién vio o cambió qué dato y cuándo. Particionada por mes; el rol de la app no puede modificarla ni borrarla.';
CREATE INDEX audit_log_client_idx ON audit_log (organization_id, client_id, occurred_at DESC) WHERE client_id IS NOT NULL;
CREATE INDEX audit_log_entity_idx ON audit_log (organization_id, entity_type, entity_id, occurred_at DESC);
CREATE INDEX audit_log_org_idx ON audit_log (organization_id, occurred_at DESC);

-- Disparador genérico: registra cambios de las tablas clínicas con el usuario
-- tomado de app.user_id. Las lecturas las registra la API.
CREATE OR REPLACE FUNCTION app.audit_row_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_old jsonb;
  v_new jsonb;
  v_row jsonb;
  v_changes jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_row := to_jsonb(NEW);
  ELSIF TG_OP = 'UPDATE' THEN
    v_old := to_jsonb(OLD);
    v_new := to_jsonb(NEW);
    v_row := v_new;
    SELECT jsonb_object_agg(n.key, jsonb_build_array(
             CASE WHEN n.key LIKE '%\_enc' THEN '"***"'::jsonb ELSE v_old -> n.key END,
             CASE WHEN n.key LIKE '%\_enc' THEN '"***"'::jsonb ELSE n.value END))
      INTO v_changes
      FROM jsonb_each(v_new) AS n
     WHERE n.key NOT IN ('updated_at', 'search_text')
       AND (v_old -> n.key) IS DISTINCT FROM n.value;
    IF v_changes IS NULL THEN
      RETURN NEW;
    END IF;
  ELSE
    v_row := to_jsonb(OLD);
  END IF;

  INSERT INTO audit_log (organization_id, actor_user_id, actor_type, action, entity_type, entity_id, client_id, changes)
  VALUES (
    (v_row ->> 'organization_id')::uuid,
    app.current_user_id(),
    CASE WHEN app.current_client_id() IS NOT NULL THEN 'client' ELSE 'user' END,
    lower(TG_OP),
    TG_TABLE_NAME,
    (v_row ->> 'id')::uuid,
    CASE WHEN TG_TABLE_NAME = 'clients' THEN (v_row ->> 'id')::uuid ELSE (v_row ->> 'client_id')::uuid END,
    v_changes);
  RETURN COALESCE(NEW, OLD);
END $$;

-- #############################################################################
-- 14. DISPARADORES updated_at y auditoría
-- #############################################################################

DO $$
DECLARE
  t text;
BEGIN
  FOR t IN
    SELECT c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'updated_at' AND NOT a.attisdropped
     WHERE n.nspname = 'public' AND c.relkind IN ('r','p')
  LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at()',
                   t || '_touch', t);
  END LOOP;

  FOREACH t IN ARRAY ARRAY[
    'clients','client_care_team','client_intake','client_conditions','client_medications','consultations',
    'client_documents','client_consents','measurement_sessions','meal_plans','training_routines',
    'progress_photos','memberships','role_permissions','subscriptions','client_questionnaire_schedules',
    'ai_summaries','appointments'
  ] LOOP
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION app.audit_row_change()',
                   t || '_audit', t);
  END LOOP;
END $$;

-- Respuestas del cuestionario: la bitácora guarda cambios y borrados, no cada alta.
CREATE TRIGGER questionnaire_responses_audit AFTER UPDATE OR DELETE ON questionnaire_responses
  FOR EACH ROW EXECUTE FUNCTION app.audit_row_change();

-- #############################################################################
-- 14b. CONTADORES DE USO Y LÍMITES DEL PLAN (migración 0002)
-- Los disparadores mantienen organization_usage y frenan un alta que pase el
-- límite del plan (error 'plan_limit'). La fila del contador queda bloqueada.
-- #############################################################################

-- Límite numérico del plan actual de la organización; NULL = sin límite.
CREATE OR REPLACE FUNCTION app.plan_limit(p_org uuid, p_key text) RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, app AS $$
  SELECT (p.limits ->> p_key)::int
    FROM subscriptions s
    JOIN plans p ON p.id = s.plan_id
   WHERE s.organization_id = p_org
     AND s.status IN ('trialing','active','past_due','suspended')
   LIMIT 1
$$;

-- Suma p_delta al contador y, si crece, verifica el límite. Lanza
-- 'plan_limit' (SQLSTATE P0001) con el nombre del límite en DETAIL.
CREATE OR REPLACE FUNCTION app.bump_usage(p_org uuid, p_counter text, p_limit_key text, p_delta int)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app AS $$
DECLARE
  v_new int;
  v_limit int;
BEGIN
  IF p_delta = 0 THEN
    RETURN;
  END IF;
  INSERT INTO organization_usage (organization_id) VALUES (p_org) ON CONFLICT (organization_id) DO NOTHING;
  EXECUTE format(
    'UPDATE organization_usage SET %1$I = greatest(%1$I + $1, 0), updated_at = now() WHERE organization_id = $2 RETURNING %1$I',
    p_counter)
  INTO v_new USING p_delta, p_org;
  IF p_delta > 0 THEN
    v_limit := app.plan_limit(p_org, p_limit_key);
    IF v_limit IS NOT NULL AND v_new > v_limit THEN
      RAISE EXCEPTION 'plan_limit' USING ERRCODE = 'P0001', DETAIL = p_limit_key, HINT = v_limit::text;
    END IF;
  END IF;
END $$;

-- Profesionales: toda membresía invitada o activa ocupa un lugar.
CREATE OR REPLACE FUNCTION app.track_membership_usage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app AS $$
DECLARE
  v_old int := CASE WHEN TG_OP <> 'INSERT' AND OLD.status <> 'disabled' THEN 1 ELSE 0 END;
  v_new int := CASE WHEN TG_OP <> 'DELETE' AND NEW.status <> 'disabled' THEN 1 ELSE 0 END;
BEGIN
  PERFORM app.bump_usage(COALESCE(NEW.organization_id, OLD.organization_id), 'professionals', 'max_professionals', v_new - v_old);
  RETURN NULL;
END $$;

-- Clientes activos: prospecto, activo o en pausa, sin archivar.
CREATE OR REPLACE FUNCTION app.track_client_usage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app AS $$
DECLARE
  v_old int := CASE WHEN TG_OP <> 'INSERT' AND OLD.archived_at IS NULL AND OLD.status IN ('prospect','active','paused') THEN 1 ELSE 0 END;
  v_new int := CASE WHEN TG_OP <> 'DELETE' AND NEW.archived_at IS NULL AND NEW.status IN ('prospect','active','paused') THEN 1 ELSE 0 END;
BEGIN
  PERFORM app.bump_usage(COALESCE(NEW.organization_id, OLD.organization_id), 'active_clients', 'max_active_clients', v_new - v_old);
  RETURN NULL;
END $$;

CREATE TRIGGER memberships_usage AFTER INSERT OR UPDATE OF status OR DELETE ON memberships
  FOR EACH ROW EXECUTE FUNCTION app.track_membership_usage();
CREATE TRIGGER clients_usage AFTER INSERT OR UPDATE OF status, archived_at OR DELETE ON clients
  FOR EACH ROW EXECUTE FUNCTION app.track_client_usage();

-- Pedidos a la IA usados en el mes en curso (0 si el contador es de otro mes).
-- El tope sale de app.plan_limit(org, 'ai_requests_month'); la API usa el de
-- su configuración cuando el plan no lo fija. El disparador suma después.
CREATE OR REPLACE FUNCTION app.ai_requests_used(p_org uuid) RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, app AS $$
  SELECT CASE WHEN u.usage_month = date_trunc('month', now())::date THEN u.ai_requests_month ELSE 0 END
    FROM organization_usage u
   WHERE u.organization_id = p_org
$$;
REVOKE ALL ON FUNCTION app.ai_requests_used(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.ai_requests_used(uuid) TO sn_app, sn_system;

-- Suma un pedido al mes en curso; si cambió el mes, empieza de cero. No lanza
-- plan_limit: el pedido ya se pagó al proveedor, así que se guarda igual.
CREATE OR REPLACE FUNCTION app.track_ai_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app AS $$
DECLARE
  v_month date := date_trunc('month', now())::date;
BEGIN
  IF NEW.status NOT IN ('ok', 'error', 'refused') THEN
    RETURN NEW;
  END IF;
  INSERT INTO organization_usage (organization_id) VALUES (NEW.organization_id) ON CONFLICT (organization_id) DO NOTHING;
  UPDATE organization_usage
     SET ai_requests_month = CASE WHEN usage_month = v_month THEN ai_requests_month + 1 ELSE 1 END,
         usage_month = v_month,
         updated_at = now()
   WHERE organization_id = NEW.organization_id;
  RETURN NEW;
END $$;

CREATE TRIGGER ai_requests_track AFTER INSERT ON ai_requests
  FOR EACH ROW EXECUTE FUNCTION app.track_ai_request();

-- #############################################################################
-- 15. ROW LEVEL SECURITY
-- #############################################################################

-- Tablas de la organización a las que el cliente (paciente) puede llegar:
-- además del aislamiento por organización, solo ve sus propias filas.
SELECT app.enable_tenant_rls(t::regclass, 'client_id') FROM unnest(ARRAY[
  'client_care_team','client_intake','client_conditions','client_medications','consultations',
  'client_documents','client_consents','measurement_sessions','measurement_values','meal_plans',
  'checklist_entries','daily_adherence','training_routines','workout_logs','client_questionnaire_schedules',
  'questionnaire_responses','questionnaire_answers','reminder_rules','notifications','appointments',
  'data_export_requests','data_subject_requests','progress_photos','device_reports','conversations',
  'messages','files'
]) AS t;
SELECT app.enable_tenant_rls('clients'::regclass, 'id');

-- El portal del cliente lee las imágenes de los ejercicios (archivos sin
-- cliente con purpose = 'exercise_media'): la política restrictiva de files se
-- parte en lectura y escritura (migración 0007, D65).
DROP POLICY client_scope ON files;
CREATE POLICY client_scope_read ON files AS RESTRICTIVE FOR SELECT
  USING ((SELECT app.current_client_id()) IS NULL
         OR client_id = (SELECT app.current_client_id())
         OR (client_id IS NULL AND purpose = 'exercise_media'));
CREATE POLICY client_scope_insert ON files AS RESTRICTIVE FOR INSERT
  WITH CHECK ((SELECT app.current_client_id()) IS NULL OR client_id = (SELECT app.current_client_id()));
CREATE POLICY client_scope_update ON files AS RESTRICTIVE FOR UPDATE
  USING ((SELECT app.current_client_id()) IS NULL OR client_id = (SELECT app.current_client_id()))
  WITH CHECK ((SELECT app.current_client_id()) IS NULL OR client_id = (SELECT app.current_client_id()));
CREATE POLICY client_scope_delete ON files AS RESTRICTIVE FOR DELETE
  USING ((SELECT app.current_client_id()) IS NULL OR client_id = (SELECT app.current_client_id()));

-- Tablas de la organización sin columna de cliente (se leen a través del padre).
SELECT app.enable_tenant_rls(t::regclass) FROM unnest(ARRAY[
  'subscriptions','subscription_events','organization_domains','organization_sequences','roles',
  'role_permissions','memberships','custom_field_definitions','meal_plan_meals','meal_plan_options',
  'meal_plan_items','meal_plan_supplements','routine_sessions','routine_exercises','workout_log_exercises',
  'notification_preferences','services','leads','membership_availability','membership_booking_settings','conversation_participants',
  'ai_requests','ai_summaries','invoices','payments','audit_log'
]) AS t;

-- Tablas 1 a 1 con la organización (la llave es organization_id).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['organization_branding','organization_usage','public_sites'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (organization_id = (SELECT app.current_org_id())) WITH CHECK (organization_id = (SELECT app.current_org_id()))', t);
  END LOOP;
END $$;

ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON organizations USING (id = (SELECT app.current_org_id()));

-- Catálogos: lo global (organization_id NULL) más lo propio.
SELECT app.enable_catalog_rls(t::regclass) FROM unnest(ARRAY[
  'consent_documents','metric_definitions','food_groups','foods','food_portions','exercises',
  'exercise_muscle_groups','exercise_media','questionnaire_templates','questionnaire_questions','learning_resources',
  'device_report_formats'
]) AS t;

-- Usuarios: cada quien se ve a sí mismo y a las personas de su organización.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY users_visible ON users FOR SELECT USING (
  id = (SELECT app.current_user_id())
  OR EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = users.id AND m.organization_id = (SELECT app.current_org_id()))
  OR EXISTS (SELECT 1 FROM clients c WHERE c.user_id = users.id AND c.organization_id = (SELECT app.current_org_id()))
);
CREATE POLICY users_self_update ON users FOR UPDATE
  USING (id = (SELECT app.current_user_id())) WITH CHECK (id = (SELECT app.current_user_id()));

ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY own_devices ON push_subscriptions
  USING (user_id = (SELECT app.current_user_id())) WITH CHECK (user_id = (SELECT app.current_user_id()));

-- Avisos y preferencias: dentro de la organización, cada quien ve solo lo suyo
-- (se puede dejar un aviso a otra persona, pero no leerlo). Migración 0009.
CREATE POLICY own_rows ON notifications AS RESTRICTIVE
  USING (user_id = (SELECT app.current_user_id())) WITH CHECK (true);
CREATE POLICY own_rows ON notification_preferences AS RESTRICTIVE
  USING (user_id = (SELECT app.current_user_id())) WITH CHECK (user_id = (SELECT app.current_user_id()));

-- Resolver la organización por dominio ANTES de iniciar sesión (pantalla de
-- acceso con logo y colores). Devuelve solo datos públicos.
CREATE OR REPLACE FUNCTION app.resolve_organization(p_host text)
RETURNS TABLE (organization_id uuid, slug citext, name text, status text, branding jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, app AS $$
  SELECT o.id, o.slug, o.name, o.status, to_jsonb(b) - 'organization_id'
    FROM organizations o
    LEFT JOIN organization_branding b ON b.organization_id = o.id
   WHERE o.slug = split_part(split_part(lower(p_host), ':', 1), '.', 1)
      OR o.id = (SELECT d.organization_id FROM organization_domains d WHERE d.hostname = split_part(lower(p_host), ':', 1))
   LIMIT 1
$$;

-- #############################################################################
-- 16. PERMISOS DE LOS ROLES
-- #############################################################################

GRANT USAGE ON SCHEMA public, app TO sn_app, sn_system;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO sn_app, sn_system;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO sn_system;
GRANT USAGE ON SEQUENCE invoice_number_seq TO sn_system;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO sn_app;
-- Credenciales: solo el módulo de autenticación (sn_system).
REVOKE ALL ON user_sessions, auth_tokens, user_mfa_factors, user_mfa_recovery_codes, platform_staff FROM sn_app;
-- Datos de la plataforma: la organización los lee, solo el proveedor los cambia.
REVOKE INSERT, UPDATE, DELETE ON plans, organizations, subscriptions, subscription_events, organization_usage,
  invoices, payments, specialties, muscle_groups FROM sn_app;
-- El dueño reporta un pago (D129); el estado, la revisión y la pasarela no le pertenecen.
GRANT INSERT (organization_id, invoice_id, amount, currency, method, paid_on, reference, reported_by) ON payments TO sn_app;
-- La bitácora es de solo inserción.
REVOKE UPDATE, DELETE ON audit_log FROM sn_app;
-- users: sin password_hash ni campos de seguridad.
REVOKE ALL ON users FROM sn_app;
GRANT SELECT (id, email, first_name, last_name, phone, avatar_url, locale, timezone, status,
              email_verified_at, mfa_enabled, last_login_at, created_at, updated_at) ON users TO sn_app;
GRANT UPDATE (first_name, last_name, phone, avatar_url, locale, timezone) ON users TO sn_app;

-- Los contadores solo se mueven por los disparadores.
REVOKE EXECUTE ON FUNCTION app.bump_usage(uuid, text, text, int) FROM PUBLIC, sn_app, sn_system;

-- Falla rápido en lugar de dejar una consulta lenta colgada.
ALTER ROLE sn_app SET statement_timeout = '5s';
ALTER ROLE sn_app SET idle_in_transaction_session_timeout = '15s';

-- #############################################################################
-- 17. PARTICIONES INICIALES (un trabajo diario crea las siguientes)
-- #############################################################################

SELECT app.ensure_monthly_partitions('checklist_entries', 3);
SELECT app.ensure_monthly_partitions('notifications', 3);
SELECT app.ensure_monthly_partitions('messages', 3);
SELECT app.ensure_monthly_partitions('audit_log', 3);

COMMIT;
