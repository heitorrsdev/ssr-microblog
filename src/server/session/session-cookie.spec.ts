import type { Request } from 'express';
import { describe, expect, it } from 'vitest';
import { readSessionToken } from './session-cookie';

const withCookie = (cookie?: string) => ({ headers: { cookie } }) as Request;

describe('readSessionToken', () => {
  it('reads sid among other cookies', () => {
    expect(readSessionToken(withCookie('theme=dark; sid=abc-123; lang=pt'))).toBe('abc-123');
  });

  it('returns undefined without a cookie header, without sid or with an empty sid', () => {
    expect(readSessionToken(withCookie())).toBeUndefined();
    expect(readSessionToken(withCookie('theme=dark'))).toBeUndefined();
    expect(readSessionToken(withCookie('sid='))).toBeUndefined();
  });

  it('does not confuse a cookie whose name ends in sid', () => {
    expect(readSessionToken(withCookie('xsid=evil'))).toBeUndefined();
  });
});
