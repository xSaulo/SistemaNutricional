-- Catálogos de la plataforma: especialidades y planes comerciales.
-- Se puede correr varias veces: actualiza lo que existe y agrega lo que falta.

INSERT INTO specialties (code, name) VALUES
  ('nutrition', 'Nutrición'),
  ('training', 'Entrenamiento')
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name;

-- Plan de prueba de 15 días. Precio y límites de los planes pagos se definen
-- cuando se fije la lista de precios.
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
