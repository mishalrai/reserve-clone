import { hashPassword, passwordProblem, verifyPassword } from './password';

describe('password', () => {
  it('hashes with argon2id and verifies', async () => {
    const h = await hashPassword('correct horse battery');
    expect(h.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(h, 'correct horse battery')).toBe(true);
    expect(await verifyPassword(h, 'wrong')).toBe(false);
    expect(await verifyPassword('garbage', 'x')).toBe(false);
  });

  it('rejects weak passwords', () => {
    expect(passwordProblem('short')).toMatch(/at least 10/);
    expect(passwordProblem('a'.repeat(129))).toMatch(/at most 128/);
    expect(passwordProblem('Password123')).toMatch(/common/);
    expect(passwordProblem('zzzzzzzzzzzz')).toMatch(/simple/);
    expect(passwordProblem('sita-sharma-2026', ['sita'])).toMatch(/name or email/);
    expect(passwordProblem('violet-anchor-93-river', ['sita'])).toBeNull();
  });
});
