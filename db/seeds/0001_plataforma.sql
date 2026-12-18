-- Catálogos de la plataforma: especialidades y planes comerciales.
-- Se puede correr varias veces: actualiza lo que existe y agrega lo que falta.

INSERT INTO specialties (code, name) VALUES
  ('nutrition', 'Nutrición'),
  ('training', 'Entrenamiento')
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name;

-- Plan de prueba de 15 días.
INSERT INTO plans (code, name, description, price_monthly, currency, trial_days, limits, features, is_public)
VALUES (
  'trial',
  'Prueba gratis',
  'Todo el sistema durante 15 días, sin tarjeta.',
  0, 'USD', 15,
  '{"max_professionals": 3, "max_active_clients": 30, "storage_mb": 1024, "ai_requests_month": 20}',
  '{"training": true, "chat": false, "ai": false}',
  false
)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  trial_days = EXCLUDED.trial_days,
  limits = EXCLUDED.limits,
  features = EXCLUDED.features;

-- Planes pagos (D130). Precios de ejemplo en colones, con IVA incluido, hasta
-- que se fije la lista de precios: cambiarlos aquí y volver a correr los
-- catálogos solo afecta las facturas nuevas.
INSERT INTO plans (code, name, description, price_monthly, currency, trial_days, limits, features, is_public)
VALUES
  ('solo', 'Independiente', 'Para quien atiende solo: una cuenta profesional.',
   14900, 'CRC', 0,
   '{"max_professionals": 1, "max_active_clients": 60, "storage_mb": 5120, "ai_requests_month": 100}',
   '{"training": true, "chat": true, "ai": true}', true),
  ('team', 'Equipo', 'Para un consultorio pequeño: hasta 5 profesionales.',
   34900, 'CRC', 0,
   '{"max_professionals": 5, "max_active_clients": 250, "storage_mb": 20480, "ai_requests_month": 400}',
   '{"training": true, "chat": true, "ai": true}', true),
  ('clinic', 'Clínica', 'Para clínicas y gimnasios: hasta 15 profesionales.',
   69900, 'CRC', 0,
   '{"max_professionals": 15, "max_active_clients": 800, "storage_mb": 51200, "ai_requests_month": 1000}',
   '{"training": true, "chat": true, "ai": true}', true)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  price_monthly = EXCLUDED.price_monthly,
  currency = EXCLUDED.currency,
  trial_days = EXCLUDED.trial_days,
  limits = EXCLUDED.limits,
  features = EXCLUDED.features,
  is_public = EXCLUDED.is_public;
