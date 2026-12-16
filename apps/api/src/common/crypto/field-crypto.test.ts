import { describe, expect, it } from 'vitest';
import type { Env } from '../../config/env';
import { FieldCryptoService } from './field-crypto.service';

const env = (over: Partial<Env> = {}) => ({ NODE_ENV: 'test', ...over }) as Env;

describe('FieldCryptoService', () => {
  it('cifra y descifra, con un texto distinto cada vez', () => {
    const c = new FieldCryptoService(env());
    const a = c.encrypt('102340567');
    const b = c.encrypt('102340567');
    expect(a.equals(b)).toBe(false);
    expect(c.decrypt(a)).toBe('102340567');
  });

  it('rechaza un dato alterado', () => {
    const c = new FieldCryptoService(env());
    const data = c.encrypt('102340567');
    data[data.length - 1] = data[data.length - 1]! ^ 0xff;
    expect(() => c.decrypt(data)).toThrow();
  });

  it('la huella depende de la organización y no del azar', () => {
    const c = new FieldCryptoService(env());
    expect(c.lookupHash('org-1', '1').equals(c.lookupHash('org-1', '1'))).toBe(true);
    expect(c.lookupHash('org-1', '1').equals(c.lookupHash('org-2', '1'))).toBe(false);
  });

  it('exige la llave en producción y valida su largo', () => {
    expect(() => new FieldCryptoService(env({ NODE_ENV: 'production' }))).toThrow(/DATA_ENCRYPTION_KEY/);
    expect(() => new FieldCryptoService(env({ DATA_ENCRYPTION_KEY: Buffer.alloc(16).toString('base64') }))).toThrow(/32 bytes/);
    const key = Buffer.alloc(32, 7).toString('base64');
    const one = new FieldCryptoService(env({ DATA_ENCRYPTION_KEY: key }));
    const other = new FieldCryptoService(env());
    expect(() => other.decrypt(one.encrypt('x'))).toThrow();
  });
});
