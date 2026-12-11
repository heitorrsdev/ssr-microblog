import { expect, test } from '@playwright/test';
import { PASSWORD, signUp, uniqueHandle } from './support';

test.describe('SSR with a session (raw HTML, without JavaScript)', () => {
  test('a logged-in page renders the user and is never publicly cached', async ({
    request,
    baseURL,
  }) => {
    const handle = await signUp(request, baseURL ?? '');
    const res = await request.get('/feed');
    const html = await res.text();

    expect(res.headers()['cache-control']).toBe('private, no-store');
    expect(res.headers()['vary']).toContain('Cookie');
    expect(html).toContain(`@${handle}`);
    expect(html).toContain('Sair');
  });

  test('an anonymous page keeps the public cache and has no user data', async ({ request }) => {
    const res = await request.get('/feed');
    const html = await res.text();

    expect(res.headers()['cache-control']).toBe('public, max-age=30, stale-while-revalidate=60');
    expect(res.headers()['vary']).toContain('Cookie');
    expect(html).toContain('Entrar');
    expect(html).not.toContain('Sair');
  });

  test('a stale session cookie is cleared, without caching the response', async ({ request }) => {
    const res = await request.get('/feed', { headers: { Cookie: 'sid=stale-token' } });

    expect(res.headers()['cache-control']).toBe('private, no-store');
    expect(res.headers()['set-cookie']).toMatch(/^sid=;.*Expires=Thu, 01 Jan 1970/);
  });

  test('settings without a session redirect to the login page with a real 302', async ({
    request,
  }) => {
    const res = await request.get('/configuracoes', { maxRedirects: 0 });

    expect(res.status()).toBe(302);
    expect(res.headers()['location']).toBe('/entrar?next=%2Fconfiguracoes');
  });

  test('the login page redirects a logged-in user to the feed', async ({ request, baseURL }) => {
    await signUp(request, baseURL ?? '');
    const res = await request.get('/entrar', { maxRedirects: 0 });

    expect(res.status()).toBe(302);
    expect(res.headers()['location']).toBe('/feed');
  });

  test('API writes from another origin are rejected', async ({ request }) => {
    const res = await request.post('/api/auth/login', {
      data: { handle: 'maria', password: 'microblog123' },
      headers: { Origin: 'https://evil.example' },
    });

    expect(res.status()).toBe(403);
  });
});

test.describe('browser', () => {
  test('signs up through the form, stays logged in after a reload and logs out', async ({
    page,
  }) => {
    const handle = uniqueHandle();
    await page.goto('/cadastro');
    await expect(page.locator('[ngh]')).toHaveCount(0);
    await page.getByLabel('Nome de usuário').fill(handle);
    await page.getByLabel('Nome de exibição').fill('Pessoa E2E');
    await page.getByLabel('Senha').fill(PASSWORD);
    await page.getByRole('button', { name: 'Criar conta' }).click();

    await expect(page).toHaveURL(/\/feed$/);
    await expect(page.getByRole('link', { name: `@${handle}` })).toBeVisible();

    await page.reload();
    await expect(page.locator('[ngh]:not(app-like-button)')).toHaveCount(0);
    await expect(page.getByRole('link', { name: `@${handle}` })).toBeVisible();

    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page.getByRole('link', { name: 'Entrar' })).toBeVisible();
  });

  test('a logged-in page hydrates from server data, without calling the API', async ({
    page,
    baseURL,
  }) => {
    await signUp(page.request, baseURL ?? '');
    const errors: string[] = [];
    const apiCalls: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => {
      if (request.url().includes('/api/')) apiCalls.push(request.url());
    });

    await page.goto('/feed');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('[ngh]:not(app-like-button)')).toHaveCount(0);

    expect(errors).toEqual([]);
    expect(apiCalls).toEqual([]);
  });

  test('a prerendered page shows the user after hydration', async ({ page, baseURL }) => {
    const handle = await signUp(page.request, baseURL ?? '');
    await page.goto('/sobre');

    await expect(page.getByRole('link', { name: `@${handle}` })).toBeVisible();
  });
});
