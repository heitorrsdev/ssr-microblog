import { describe, expect, it } from 'vitest';
import { applySessionCachePolicy } from './session-cache-policy';

const page = (headers: Record<string, string>, status = 200) =>
  new Response(status === 302 ? null : '<html></html>', { status, headers });

describe('applySessionCachePolicy', () => {
  it('keeps the route header for a visitor without a session cookie and varies on Cookie', () => {
    const result = applySessionCachePolicy(page({ 'Cache-Control': 'public, max-age=60' }), false);

    expect(result.headers.get('Cache-Control')).toBe('public, max-age=60');
    expect(result.headers.get('Vary')).toBe('Cookie');
  });

  it('forces private, no-store when the request carries the session cookie', () => {
    const result = applySessionCachePolicy(page({ 'Cache-Control': 'public, max-age=60' }), true);

    expect(result.headers.get('Cache-Control')).toBe('private, no-store');
    expect(result.headers.get('Vary')).toBe('Cookie');
  });

  it('keeps status, body, Location and existing Vary values', async () => {
    const redirect = applySessionCachePolicy(
      page({ Location: '/entrar?next=%2Fconfiguracoes', Vary: 'X-Forwarded-Prefix' }, 302),
      true,
    );
    const ok = applySessionCachePolicy(page({}), false);

    expect(redirect.status).toBe(302);
    expect(redirect.headers.get('Location')).toBe('/entrar?next=%2Fconfiguracoes');
    expect(redirect.headers.get('Vary')).toBe('X-Forwarded-Prefix, Cookie');
    expect(await ok.text()).toBe('<html></html>');
  });
});
