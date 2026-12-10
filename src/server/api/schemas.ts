import { z } from 'zod';

export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export const idParams = z.object({
  id: z.coerce.number().int().positive(),
});

export const handleParams = z.object({
  handle: z.string().regex(/^[a-z0-9_]{2,20}$/),
});

export const signupBody = z.object({
  handle: z.string().regex(/^[a-z0-9_]{3,20}$/),
  displayName: z.string().trim().min(1).max(50),
  password: z.string().min(8).max(128),
});

export const loginBody = z.object({
  handle: z.string().min(1).max(20),
  password: z.string().min(1).max(128),
});

export const postBody = z.object({
  body: z.string().trim().min(1).max(280),
});

export const profileBody = z.object({
  displayName: z.string().trim().min(1).max(50),
  bio: z.string().trim().max(160),
});
