-- Roles de la base para desarrollo local. Docker lo corre una sola vez, al crear
-- el volumen. En producción se corre lo mismo con una contraseña fuerte.
--
--   sn_app    : peticiones web, sujeto a RLS.
--   sn_system : autenticación, panel del proveedor y trabajador; sin RLS.
--   sn_api    : usuario con el que se conecta la API. NOINHERIT: no tiene
--               permisos propios; cada transacción hace SET LOCAL ROLE sn_app
--               o sn_system. Si algo consulta fuera de una transacción, falla.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sn_app') THEN
    CREATE ROLE sn_app NOLOGIN NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sn_system') THEN
    CREATE ROLE sn_system NOLOGIN BYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sn_api') THEN
    CREATE ROLE sn_api LOGIN NOINHERIT PASSWORD 'sn_api_dev';
  END IF;
END $$;

GRANT sn_app, sn_system TO sn_api;
