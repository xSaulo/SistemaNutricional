import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ENV, Env } from '../../config/env';

const VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;

/**
 * Cifrado de datos personales en columnas (cédula). AES-256-GCM con una llave
 * de la configuración (DATA_ENCRYPTION_KEY). El texto cifrado lleva delante un
 * byte de versión para poder rotar la llave más adelante. Para buscar
 * duplicados sin descifrar se guarda además un HMAC con una llave derivada.
 * Nada de esto se escribe en los registros.
 */
@Injectable()
export class FieldCryptoService {
  private readonly encKey: Buffer;
  private readonly macKey: Buffer;

  constructor(@Inject(ENV) env: Env) {
    const master = resolveMasterKey(env);
    this.encKey = Buffer.from(hkdfSync('sha256', master, Buffer.alloc(0), 'sn:field-encryption:v1', 32));
    this.macKey = Buffer.from(hkdfSync('sha256', master, Buffer.alloc(0), 'sn:field-lookup:v1', 32));
  }

  encrypt(plain: string): Buffer {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.encKey, iv);
    const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), body]);
  }

  decrypt(data: Buffer): string {
    if (data.length < 1 + IV_BYTES + TAG_BYTES || data[0] !== VERSION) throw new Error('Dato cifrado con un formato desconocido.');
    const iv = data.subarray(1, 1 + IV_BYTES);
    const tag = data.subarray(1 + IV_BYTES, 1 + IV_BYTES + TAG_BYTES);
    const decipher = createDecipheriv('aes-256-gcm', this.encKey, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data.subarray(1 + IV_BYTES + TAG_BYTES)), decipher.final()]).toString('utf8');
  }

  /** Huella para comparar valores iguales dentro de una organización sin descifrar. */
  lookupHash(orgId: string, value: string): Buffer {
    return createHmac('sha256', this.macKey).update(`${orgId}:${value}`).digest();
  }
}

/** La llave maestra: 32 bytes en base64. Fuera de producción hay una de desarrollo fija. */
function resolveMasterKey(env: Env): Buffer {
  if (env.DATA_ENCRYPTION_KEY) {
    const key = Buffer.from(env.DATA_ENCRYPTION_KEY, 'base64');
    if (key.length !== 32) throw new Error('DATA_ENCRYPTION_KEY debe ser de 32 bytes en base64.');
    return key;
  }
  if (env.NODE_ENV === 'production') throw new Error('Falta DATA_ENCRYPTION_KEY: es obligatoria en producción.');
  return createHash('sha256').update('sistema-nutricional:llave-de-desarrollo').digest();
}
