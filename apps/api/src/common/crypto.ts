import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto';

export const sha256 = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex');

export const randomToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');

export const randomDigits = (length = 6): string =>
  Array.from({ length }, () => randomInt(0, 10).toString()).join('');

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Keyed hash for short secrets (one-time codes) so a database leak alone cannot brute-force them offline. */
export const hmac = (key: string, value: string): string => createHmac('sha256', key).update(value).digest('hex');

const keyFrom = (secret: string): Buffer => createHash('sha256').update(secret).digest();

/** AES-256-GCM; output is iv.tag.ciphertext in base64url. */
export function encrypt(secret: string, plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}

export function decrypt(secret: string, payload: string): string {
  const [iv, tag, data] = payload.split('.').map((p) => Buffer.from(p, 'base64url'));
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(secret), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Human-readable but unguessable booking reference, e.g. SW-7K2M9QXA4T. */
export function bookingReference(): string {
  let out = '';
  for (let i = 0; i < 10; i++) out += REF_ALPHABET[randomInt(0, REF_ALPHABET.length)];
  return `SW-${out}`;
}
