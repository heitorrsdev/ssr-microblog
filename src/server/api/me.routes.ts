import { Router } from 'express';
import type { SessionDto } from '../../shared/dto';
import { toMeDto } from '../services/mappers';
import { currentUser } from '../session/session.middleware';

export function createMeRouter(): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    const user = currentUser(res);
    const body: SessionDto = { user: user ? toMeDto(user) : null };
    res.json(body);
  });

  return router;
}
