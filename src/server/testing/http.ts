import type { Express } from 'express';
import request from 'supertest';

export const SAME_ORIGIN = { Host: 'localhost', Origin: 'http://localhost' };

export async function loggedInAgent(app: Express, handle: string, password: string) {
  const agent = request.agent(app);
  await agent.post('/api/auth/login').set(SAME_ORIGIN).send({ handle, password }).expect(200);
  return agent;
}
