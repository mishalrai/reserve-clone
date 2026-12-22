import { hash, verify } from '@node-rs/argon2';

// OWASP password-storage baseline for Argon2id: 19 MiB memory, 2 iterations, 1 lane.
// Algorithm 2 is Argon2id (the enum is not usable under isolatedModules).
const OPTIONS = { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (password: string): Promise<string> => hash(password, OPTIONS);

export async function verifyPassword(hashed: string, password: string): Promise<boolean> {
  try {
    return await verify(hashed, password);
  } catch {
    return false;
  }
}

let dummy: Promise<string> | null = null;

/** Spend the same time as a real check when the account does not exist. */
export async function burnPasswordCheck(password: string): Promise<void> {
  dummy ??= hashPassword('not-a-real-password');
  await verifyPassword(await dummy, password);
}

const COMMON = new Set([
  'password123', 'password1234', '1234567890', '12345678910', 'qwertyuiop', 'qwerty12345', 'iloveyou123',
  'letmein12345', 'welcome12345', 'admin123456', 'administrator', 'changeme123', 'passw0rd123', 'abcdefghij',
  'aaaaaaaaaa', '0000000000', '1111111111', 'nepal12345', 'kathmandu123',
]);

/** Returns a reason the password is unacceptable, or null when it is fine. */
export function passwordProblem(password: string, context: string[] = []): string | null {
  if (password.length < 10) return 'Password must be at least 10 characters';
  if (password.length > 128) return 'Password must be at most 128 characters';
  const lower = password.toLowerCase();
  if (COMMON.has(lower)) return 'Password is too common';
  if (/^(.)\1+$/.test(password)) return 'Password is too simple';
  for (const piece of context) {
    const p = piece.toLowerCase();
    if (p.length >= 4 && lower.includes(p)) return 'Password must not contain your name or email';
  }
  return null;
}
