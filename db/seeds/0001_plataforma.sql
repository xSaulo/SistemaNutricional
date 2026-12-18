-- Catálogos de la plataforma: especialidades y planes de referencia.
-- Se puede correr varias veces: actualiza lo que existe y agrega lo que falta.

INSERT INTO specialties (code, name) VALUES
  ('nutrition', 'Nutrición'),
  ('training', 'Entrenamiento')
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name;

-- Planes de referencia (D130). Desde D139 el sistema no cobra ni asigna planes:
-- una organización no tiene suscripción y por eso no tiene límites. Quedan como
-- catálogo para cuando el proveedor quiera fijar límites por clínica.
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
