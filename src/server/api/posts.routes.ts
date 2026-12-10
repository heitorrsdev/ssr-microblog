import { Router } from 'express';
import type { LikesService } from '../services/likes.service';
import type { PostsService } from '../services/posts.service';
import { currentUser, requireUser } from '../session/session.middleware';
import { idParams, pageQuery, postBody } from './schemas';

export function createPostsRouter(services: { posts: PostsService; likes: LikesService }): Router {
  const router = Router();

  router.get('/', (req, res) => {
    res.json(services.posts.list(pageQuery.parse(req.query), currentUser(res)?.id));
  });

  router.post('/', (req, res) => {
    const user = requireUser(res);
    const { body } = postBody.parse(req.body);
    res.status(201).json(services.posts.create(user.id, body));
  });

  router.get('/:id', (req, res) => {
    const { id } = idParams.parse(req.params);
    res.json(services.posts.get(id, currentUser(res)?.id));
  });

  router.delete('/:id', (req, res) => {
    const user = requireUser(res);
    const { id } = idParams.parse(req.params);
    services.posts.delete(user.id, id);
    res.status(204).end();
  });

  router.put('/:id/like', (req, res) => {
    const user = requireUser(res);
    const { id } = idParams.parse(req.params);
    res.json(services.likes.like(user.id, id));
  });

  router.delete('/:id/like', (req, res) => {
    const user = requireUser(res);
    const { id } = idParams.parse(req.params);
    res.json(services.likes.unlike(user.id, id));
  });

  return router;
}
