import { base32Decode, base32Encode, generateTotpSecret, totp, verifyTotp } from './totp';

describe('totp', () => {
  // RFC 6238 appendix B uses the ASCII secret "12345678901234567890" with SHA-1 (8-digit codes).
  const secret = base32Encode(Buffer.from('12345678901234567890'));

  it.each([
    [59, '94287082'],
    [1111111109, '07081804'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
  ])('matches the RFC 6238 vector at t=%i', (seconds, expected) => {
    expect(totp(secret, seconds * 1000, 30, 8)).toBe(expected);
  });

  it('round-trips base32', () => {
    const s = generateTotpSecret();
    expect(base32Encode(base32Decode(s))).toBe(s);
  });

  it('accepts adjacent steps and rejects anything further or malformed', () => {
    const now = 1_700_000_000_000;
    expect(verifyTotp(secret, totp(secret, now), now)).toBe(true);
    expect(verifyTotp(secret, totp(secret, now - 30_000), now)).toBe(true);
    expect(verifyTotp(secret, totp(secret, now - 90_000), now)).toBe(false);
    expect(verifyTotp(secret, '12345', now)).toBe(false);
    expect(verifyTotp(secret, 'abcdef', now)).toBe(false);
  });
});
