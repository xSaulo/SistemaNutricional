import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ZodError } from 'zod';
import { AppModule } from '../../app.module';
import { ProvisioningService } from '../../modules/auth/provisioning.service';
import { loadEnvFile } from './load-env-file';

/**
 * Herramienta del proveedor para las organizaciones (D140). Se corre en el
 * servidor:
 *
 *   pnpm --filter @sn/api plataforma crear --direccion clinica-x --nombre "Clínica X" \
 *        --correo duena@x.com --nombre-duena Ana --apellidos-duena Duarte
 *   pnpm --filter @sn/api plataforma listar
 *   pnpm --filter @sn/api plataforma suspender --direccion clinica-x --motivo "Pidió pausar"
 *   pnpm --filter @sn/api plataforma reactivar --direccion clinica-x
 *
 * Crear deja la organización activa, sin prueba ni plan (D139), y manda la
 * invitación a la persona dueña; volver a correrlo con los mismos datos la reenvía.
 */
const HELP = `Uso: plataforma <crear|listar|suspender|reactivar> [opciones]
  crear      --direccion --nombre --correo --nombre-duena --apellidos-duena
  listar
  suspender  --direccion [--motivo]
  reactivar  --direccion`;

const STATUS_LABEL: Record<string, string> = { active: 'activa', trial: 'activa', past_due: 'activa', suspended: 'suspendida', cancelled: 'cancelada', archived: 'archivada' };

function options(args: string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (!a.startsWith('--')) throw new Error(`No entiendo «${a}».\n${HELP}`);
    const value = args[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`Falta el valor de ${a}.`);
    out.set(a.slice(2), value);
    i++;
  }
  return out;
}

function required(opts: Map<string, string>, key: string): string {
  const v = opts.get(key);
  if (!v) throw new Error(`Falta --${key}.\n${HELP}`);
  return v;
}

async function main() {
  loadEnvFile();
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === 'ayuda' || command === '--help') {
    console.log(HELP);
    return;
  }
  const opts = options(rest);
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  try {
    const provider = app.get(ProvisioningService);
    switch (command) {
      case 'crear': {
        const res = await provider.createOrganization({
          slug: required(opts, 'direccion'),
          name: required(opts, 'nombre'),
          owner: { email: required(opts, 'correo'), firstName: required(opts, 'nombre-duena'), lastName: required(opts, 'apellidos-duena') },
        });
        console.log(res.created ? `Organización ${res.slug} creada.` : `La organización ${res.slug} ya existía.`);
        console.log(
          res.mailSent
            ? 'Se mandó la invitación a la persona dueña; el enlace vence en 7 días.'
            : 'No se pudo mandar la invitación. Revisá el correo del servidor y corré el mismo comando otra vez para reenviarla.',
        );
        if (!res.mailSent) process.exitCode = 1;
        break;
      }
      case 'listar': {
        const rows = await provider.list();
        if (!rows.length) console.log('Todavía no hay organizaciones.');
        for (const r of rows) {
          const reason = r.suspensionReason ? ` (${r.suspensionReason})` : '';
          const pros = r.professionals === 1 ? '1 profesional' : `${r.professionals} profesionales`;
          const clients = r.activeClients === 1 ? '1 cliente activo' : `${r.activeClients} clientes activos`;
          console.log(`${r.slug}\t${r.name}\t${STATUS_LABEL[r.status] ?? r.status}${reason}\t${pros}\t${clients}`);
        }
        break;
      }
      case 'suspender':
        await provider.setSuspended(required(opts, 'direccion'), true, opts.get('motivo'));
        console.log('Organización suspendida: nadie del equipo ni los clientes pueden entrar. No se borró nada.');
        break;
      case 'reactivar':
        await provider.setSuspended(required(opts, 'direccion'), false);
        console.log('Organización activa de nuevo.');
        break;
      default:
        throw new Error(`No conozco el comando «${command}».\n${HELP}`);
    }
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  if (err instanceof ZodError) console.error(err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n'));
  else console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
