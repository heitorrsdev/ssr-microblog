import { Router } from 'express';
import type { SessionDto } from '../../shared/dto';
import { toMeDto } from '../services/mappers';
import type { UsersService } from '../services/users.service';
import { currentUser, requireUser } from '../session/session.middleware';
import { profileBody } from './schemas';

export function createMeRouter(users: UsersService): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    const user = currentUser(res);
    const body: SessionDto = { user: user ? toMeDto(user) : null };
    res.json(body);
  });

  router.patch('/', (req, res) => {
    const user = requireUser(res);
    res.json(users.updateProfile(user.id, profileBody.parse(req.body)));
  });

  return router;
}
