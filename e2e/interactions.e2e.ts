import { expect, test } from '@playwright/test';
import { signUp } from './support';

test('posts, likes (first click after load) and deletes a post', async ({ page, baseURL }) => {
  await signUp(page.request, baseURL ?? '');
  const body = `Post E2E ${Date.now()}`;

  await page.goto('/feed');
  await page.getByLabel('Novo post').fill(body);
  await page.getByRole('button', { name: 'Publicar' }).click();
  const card = page.locator('.post-card', { hasText: body });
  await expect(card).toBeVisible();

  await card.locator('a.when').click();
  await expect(page).toHaveURL(/\/p\/\d+$/);
  await page.reload();
  const like = page.locator('button.like');
  const dehydratedLike = page.locator('app-post-card app-like-button[ngh]');
  await expect(dehydratedLike).toHaveCount(1);
  await like.click();
  await expect(like).toHaveAttribute('aria-pressed', 'true');
  await expect(like).toHaveAttribute('aria-label', 'Curtir, 1 curtida');
  await expect(dehydratedLike).toHaveCount(0);

  await page.reload();
  await expect(page.locator('button.like')).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Excluir' }).click();
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page).toHaveURL(/\/feed$/);
  await expect(page.getByText(body)).toHaveCount(0);
});

test('the server renders the like state of the logged-in viewer', async ({ request, baseURL }) => {
  await signUp(request, baseURL ?? '');
  const created = await request.post('/api/posts', {
    data: { body: 'curtido no servidor' },
    headers: { Origin: baseURL ?? '' },
  });
  const { id } = (await created.json()) as { id: number };
  await request.put(`/api/posts/${id}/like`, { headers: { Origin: baseURL ?? '' } });

  const html = await (await request.get(`/p/${id}`)).text();

  expect(html).toContain('aria-pressed="true"');
});

test('a visitor who clicks like is sent to the login page and back', async ({ page }) => {
  await page.goto('/p/48');
  await page.locator('button.like').first().click();

  await expect(page).toHaveURL(/\/entrar\?next=%2Fp%2F48$/);
});
