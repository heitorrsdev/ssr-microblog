import { beforeEach, describe, expect, it } from 'vitest';
import { createLoginLimiter, type LoginLimiter } from './login-limiter';

const MINUTE = 60_000;

describe('LoginLimiter', () => {
  let clock: number;
  let limiter: LoginLimiter;

  beforeEach(() => {
    clock = 0;
    limiter = createLoginLimiter({ now: () => clock });
  });

  const fail = (key: string, times: number) => {
    for (let i = 0; i < times; i++) limiter.hit(key);
  };

  it('allows up to 4 failures and blocks on the 5th for the rest of the window', () => {
    fail('ip|maria', 4);
    expect(limiter.retryAfterSeconds('ip|maria')).toBe(0);

    fail('ip|maria', 1);
    expect(limiter.retryAfterSeconds('ip|maria')).toBe(900);
  });

  it('counts the window from the first failure', () => {
    fail('ip|maria', 1);
    clock = 10 * MINUTE;
    fail('ip|maria', 4);

    expect(limiter.retryAfterSeconds('ip|maria')).toBe(300);
  });

  it('unblocks when the window ends', () => {
    fail('ip|maria', 5);
    clock = 15 * MINUTE;

    expect(limiter.retryAfterSeconds('ip|maria')).toBe(0);
  });

  it('reset clears the failures', () => {
    fail('ip|maria', 5);
    limiter.reset('ip|maria');

    expect(limiter.retryAfterSeconds('ip|maria')).toBe(0);
  });

  it('keeps keys independent', () => {
    fail('ip|maria', 5);

    expect(limiter.retryAfterSeconds('ip|joao')).toBe(0);
  });
});
