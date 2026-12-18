# Sistema Nutricional

Plataforma web para nutricionistas, entrenadores y sus clientes, disponible en alquiler mensual o como instalación independiente.

- [Arquitectura](docs/arquitectura.md)
- [Base de datos](docs/base-de-datos.md)
- [Esquema SQL de referencia](db/schema.sql)
- [Guía para sesiones de Claude](CLAUDE.md)

Estado: fase 1 en construcción. Ya funcionan la base de datos, el inicio de sesión y las pantallas de acceso.

## Correrlo en tu computadora

Necesitás Node 22, pnpm 10 (`corepack enable`) y Docker.

```bash
# 1. Servicios: Postgres, MinIO (archivos) y Mailpit (correo de prueba)
docker compose up -d

# 2. Dependencias y configuración
pnpm install
cp apps/api/.env.example apps/api/.env

# 3. Base de datos: tablas, catálogos y una clínica de demostración
pnpm --filter @sn/shared build
pnpm db:migrate
pnpm db:seed
pnpm db:seed:demo

# 4. API (puerto 3000) y web (puerto 5173) con recarga automática
pnpm dev
```

Abrí <http://demo.localhost:5173>. Cada organización entra por su subdominio; los navegadores resuelven `*.localhost` solos.

Cuentas de la demostración (contraseña `Demo12345!`):

| Correo | Perfil |
|---|---|
| `duena@demo.test` | Dueña de la clínica (todos los permisos) |
| `nutri@demo.test` | Nutricionista |
| `cliente@demo.test` | Cliente (portal) |

Para probar el registro de una organización nueva (queda activa, sin prueba ni plan), abrí <http://localhost:5173> (la dirección de la plataforma, sin subdominio). La organización nueva queda en `http://<dirección>.localhost:5173`.

Para montar una clínica como proveedor, sin pasar por el registro:

```bash
pnpm --filter @sn/api plataforma crear --direccion clinica-x --nombre "Clínica X" \
  --correo duena@clinica-x.com --nombre-duena Ana --apellidos-duena Duarte
pnpm --filter @sn/api plataforma listar
pnpm --filter @sn/api plataforma suspender --direccion clinica-x --motivo "Pidió pausar"
pnpm --filter @sn/api plataforma reactivar --direccion clinica-x
```

Los correos (bienvenida, invitaciones, recuperar contraseña) llegan a Mailpit: <http://localhost:8025>. Los logos subidos se guardan en `apps/api/storage/` (no va al repositorio).

## Pruebas

```bash
pnpm typecheck
pnpm test
```

Las pruebas de la API crean de cero la base `sistema_nutricional_test` en el Postgres de Docker, así que necesitan `docker compose up -d postgres`.

## Estructura

```
apps/api         API en NestJS (acceso, organizaciones, equipo, clientes; más módulos por fase)
apps/web         Web en React: panel del equipo y portal del cliente
packages/shared  Esquemas Zod, permisos y reglas compartidas entre API y web
db/migrations    Migraciones SQL en orden (no se editan una vez aplicadas)
db/seeds         Catálogos de la plataforma
```
