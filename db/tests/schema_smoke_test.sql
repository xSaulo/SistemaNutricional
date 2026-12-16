-- Prueba rápida del esquema: aislamiento entre organizaciones (RLS), portal del
-- cliente, restricciones e índices. Correr SOLO en una base desechable,
-- después de db/schema.sql:
--   psql -d sn_prueba -f db/schema.sql && psql -d sn_prueba -f db/tests/schema_smoke_test.sql
-- Cada caso imprime 'ok: ...' o una cuenta esperada.

\set ON_ERROR_STOP 1
CREATE ROLE tester LOGIN IN ROLE sn_app;
-- datos de prueba como superusuario
INSERT INTO organizations (id, slug, name) VALUES
 ('00000000-0000-7000-8000-00000000000a','clinica-a','Clínica A'),
 ('00000000-0000-7000-8000-00000000000b','clinica-b','Clínica B');
INSERT INTO users (id,email,first_name,last_name,password_hash) VALUES
 ('00000000-0000-7000-8000-0000000000a1','pro@a.com','Ana','Pro','x'),
 ('00000000-0000-7000-8000-0000000000c1','cli@a.com','José','Pérez','x');
INSERT INTO roles (organization_id,id,key,name) VALUES ('00000000-0000-7000-8000-00000000000a','00000000-0000-7000-8000-0000000000f1','owner','Dueño');
INSERT INTO memberships (organization_id,id,user_id,role_id,status) VALUES ('00000000-0000-7000-8000-00000000000a','00000000-0000-7000-8000-0000000000e1','00000000-0000-7000-8000-0000000000a1','00000000-0000-7000-8000-0000000000f1','active');
INSERT INTO clients (organization_id,id,user_id,code,first_name,last_name) VALUES
 ('00000000-0000-7000-8000-00000000000a','00000000-0000-7000-8000-0000000000d1','00000000-0000-7000-8000-0000000000c1','1','José','Pérez Núñez'),
 ('00000000-0000-7000-8000-00000000000a','00000000-0000-7000-8000-0000000000d2',NULL,'2','María','Rojas'),
 ('00000000-0000-7000-8000-00000000000b','00000000-0000-7000-8000-0000000000d3',NULL,'1','Otro','Cliente');
INSERT INTO metric_definitions (id,code,name,category,unit) VALUES ('00000000-0000-7000-8000-0000000000aa','weight','Peso','anthropometry','kg');

SET ROLE tester;
SELECT 'sin contexto ve clientes: ' || count(*) FROM clients;
BEGIN;
SELECT set_config('app.org_id','00000000-0000-7000-8000-00000000000a',true), set_config('app.user_id','00000000-0000-7000-8000-0000000000a1',true);
SELECT 'org A ve clientes: ' || count(*) FROM clients;
SELECT 'busqueda sin tilde: ' || string_agg(first_name,',') FROM clients WHERE search_text % 'jose perez nunez';
SELECT 'usuarios visibles: ' || count(*) FROM users;
-- medición y gráfico
INSERT INTO measurement_sessions (organization_id,id,client_id,measured_at) VALUES ('00000000-0000-7000-8000-00000000000a','00000000-0000-7000-8000-0000000000b1','00000000-0000-7000-8000-0000000000d1','2026-12-01');
INSERT INTO measurement_values (organization_id,session_id,metric_id,client_id,measured_at,value) VALUES ('00000000-0000-7000-8000-00000000000a','00000000-0000-7000-8000-0000000000b1','00000000-0000-7000-8000-0000000000aa','00000000-0000-7000-8000-0000000000d1','2026-12-01',80.5);
UPDATE measurement_sessions SET measured_at='2026-12-02' WHERE id='00000000-0000-7000-8000-0000000000b1';
SELECT 'sync fecha: ' || measured_at FROM measurement_values;
-- checklist
INSERT INTO checklist_entries (organization_id,entry_date,client_id,item_type,ref_id) VALUES ('00000000-0000-7000-8000-00000000000a',current_date,'00000000-0000-7000-8000-0000000000d1','meal','00000000-0000-7000-8000-000000000111');
INSERT INTO checklist_entries (organization_id,entry_date,client_id,item_type,quantity_ml) VALUES ('00000000-0000-7000-8000-00000000000a',current_date,'00000000-0000-7000-8000-0000000000d1','water',250),('00000000-0000-7000-8000-00000000000a',current_date,'00000000-0000-7000-8000-0000000000d1','water',500);
SAVEPOINT s1;
DO $$ BEGIN
  INSERT INTO checklist_entries (organization_id,entry_date,client_id,item_type,ref_id) VALUES ('00000000-0000-7000-8000-00000000000a',current_date,'00000000-0000-7000-8000-0000000000d1','meal','00000000-0000-7000-8000-000000000111');
  RAISE EXCEPTION 'NO DEBIA PERMITIR DUPLICADO';
EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'ok: comida duplicada rechazada';
END $$;
-- insertar en otra organización
DO $$ BEGIN
  INSERT INTO clients (organization_id,code,first_name,last_name) VALUES ('00000000-0000-7000-8000-00000000000b','9','X','Y');
  RAISE EXCEPTION 'NO DEBIA PERMITIR OTRA ORG';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'ok: insertar en otra organización rechazado';
END $$;
-- leer password_hash
DO $$ BEGIN
  PERFORM password_hash FROM users;
  RAISE EXCEPTION 'NO DEBIA LEER password_hash';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'ok: password_hash no legible';
END $$;
-- citas traslapadas
INSERT INTO appointments (organization_id,client_id,membership_id,starts_at,ends_at,status) VALUES ('00000000-0000-7000-8000-00000000000a','00000000-0000-7000-8000-0000000000d1','00000000-0000-7000-8000-0000000000e1','2026-12-20 10:00-06','2026-12-20 11:00-06','confirmed');
DO $$ BEGIN
  INSERT INTO appointments (organization_id,client_id,membership_id,starts_at,ends_at,status) VALUES ('00000000-0000-7000-8000-00000000000a','00000000-0000-7000-8000-0000000000d2','00000000-0000-7000-8000-0000000000e1','2026-12-20 10:30-06','2026-12-20 11:30-06','confirmed');
  RAISE EXCEPTION 'NO DEBIA PERMITIR TRASLAPE';
EXCEPTION WHEN exclusion_violation THEN RAISE NOTICE 'ok: cita traslapada rechazada';
END $$;
UPDATE clients SET phone='8888-8888' WHERE id='00000000-0000-7000-8000-0000000000d2';
SELECT 'auditoria: ' || action || ' ' || entity_type || ' ' || coalesce(changes::text,'') FROM audit_log ORDER BY occurred_at;
DO $$ BEGIN
  DELETE FROM audit_log;
  RAISE EXCEPTION 'NO DEBIA BORRAR BITACORA';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'ok: bitácora no se puede borrar';
END $$;
COMMIT;
-- Portal del cliente José
BEGIN;
SELECT set_config('app.org_id','00000000-0000-7000-8000-00000000000a',true), set_config('app.user_id','00000000-0000-7000-8000-0000000000c1',true), set_config('app.client_id','00000000-0000-7000-8000-0000000000d1',true);
SELECT 'cliente ve clientes: ' || count(*) FROM clients;
SELECT 'cliente ve checklist: ' || count(*) FROM checklist_entries;
SELECT 'cliente ve citas: ' || count(*) FROM appointments;
COMMIT;
RESET ROLE;
SELECT 'resolve: ' || name FROM app.resolve_organization('clinica-a.miapp.com');
EXPLAIN (COSTS OFF) SELECT measured_at, value FROM measurement_values WHERE organization_id='00000000-0000-7000-8000-00000000000a' AND client_id='00000000-0000-7000-8000-0000000000d1' AND metric_id='00000000-0000-7000-8000-0000000000aa' ORDER BY measured_at DESC;
