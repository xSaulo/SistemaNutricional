import { randomBytes } from 'node:crypto';

/**
 * UUID versión 7 (RFC 9562): los primeros 48 bits son la hora en milisegundos,
 * así que los ids nuevos quedan juntos en los índices, igual que los de
 * app.uuid_v7(). Se usa cuando la API necesita el id antes de insertar
 * (por ejemplo, para guardar un plan con sus hijos en lotes).
 */
export function uuidv7(now = Date.now()): string {
  const b = randomBytes(16);
  let ms = BigInt(now);
  for (let i = 5; i >= 0; i--) {
    b[i] = Number(ms & 0xffn);
    ms >>= 8n;
  }
  b[6] = (b[6]! & 0x0f) | 0x70;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
