import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, newTotpSecret, otpauthUrl, totpCode, totpStep, verifyTotp } from '../src/common/auth/totp';

const RFC_KEY = Buffer.from('12345678901234567890');

describe('TOTP (RFC 6238)', () => {
  it('da los códigos de los vectores de prueba del RFC (SHA-1, 8 dígitos)', () => {
    const cases: Array<[number, string]> = [
      [59, '94287082'],
      [1111111109, '07081804'],
      [1111111111, '14050471'],
      [1234567890, '89005924'],
      [2000000000, '69279037'],
    ];
    for (const [seconds, code] of cases) expect(totpCode(RFC_KEY, Math.floor(seconds / 30), 8)).toBe(code);
  });

  it('base32 ida y vuelta', () => {
    expect(base32Encode(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(base32Decode('MZXW6YTBOI').toString()).toBe('foobar');
    expect(base32Decode('mzxw 6ytb-oi').toString()).toBe('foobar');
    expect(newTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
  });

  it('acepta un paso antes o después y no repite un paso usado', () => {
    const secret = newTotpSecret();
    const now = new Date('2026-12-17T12:00:10Z');
    const step = totpStep(now);
    expect(verifyTotp(secret, totpCode(secret, step), { now })).toBe(step);
    expect(verifyTotp(secret, totpCode(secret, step - 1), { now })).toBe(step - 1);
    expect(verifyTotp(secret, totpCode(secret, step + 1), { now })).toBe(step + 1);
    expect(verifyTotp(secret, totpCode(secret, step - 2), { now })).toBeNull();
    expect(verifyTotp(secret, totpCode(secret, step), { now, afterStep: step })).toBeNull();
    expect(verifyTotp(secret, '12345', { now })).toBeNull();
  });

  it('arma el enlace otpauth', () => {
    const url = otpauthUrl({ secret: 'ABC', issuer: 'Clínica X', account: 'ana@x.test' });
    expect(url.startsWith('otpauth://totp/Cl%C3%ADnica%20X%3Aana%40x.test?')).toBe(true);
    expect(new URL(url).searchParams.get('secret')).toBe('ABC');
  });
});
