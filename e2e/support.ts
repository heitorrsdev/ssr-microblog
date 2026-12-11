import { expect, type APIRequestContext } from '@playwright/test';

export const PASSWORD = 'senha-e2e-123';

export function uniqueHandle(): string {
  return `e2e_${Math.random().toString(36).slice(2, 12)}`;
}

export async function signUp(request: APIRequestContext, baseURL: string): Promise<string> {
  const handle = uniqueHandle();
  const res = await request.post('/api/auth/signup', {
    data: { handle, displayName: 'Pessoa E2E', password: PASSWORD },
    headers: { Origin: baseURL },
  });
  expect(res.status()).toBe(201);
  return handle;
}
