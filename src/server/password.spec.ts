import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './password';

describe('password', () => {
  it('hashes in the scrypt$N$r$p$salt$hash format', async () => {
    expect(await hashPassword('correct-horse')).toMatch(/^scrypt\$16384\$8\$1\$[\w-]+\$[\w-]+$/);
  });

  it('verifies the right password and rejects a wrong one', async () => {
    const stored = await hashPassword('correct-horse');

    expect(await verifyPassword('correct-horse', stored)).toBe(true);
    expect(await verifyPassword('wrong-horse', stored)).toBe(false);
  });

  it('uses a random salt, so equal passwords get different hashes', async () => {
    expect(await hashPassword('same')).not.toBe(await hashPassword('same'));
  });

  it.each(['plain-text', 'scrypt$16384$8$1$c2FsdA$', 'scrypt$16384$8$1$c2FsdA$YWJj'])(
    'rejects a malformed stored value (%s)',
    async (stored) => {
      expect(await verifyPassword('anything', stored)).toBe(false);
    },
  );
});
