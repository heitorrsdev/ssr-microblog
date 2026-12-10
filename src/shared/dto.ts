export interface AuthorDto {
  handle: string;
  displayName: string;
}

export interface PostDto {
  id: number;
  body: string;
  createdAt: string;
  author: AuthorDto;
  likeCount: number;
  likedByMe: boolean;
}

export interface UserDto {
  handle: string;
  displayName: string;
  bio: string;
  createdAt: string;
  postCount: number;
}

export interface Page<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface MeDto {
  handle: string;
  displayName: string;
  bio: string;
}

export interface SessionDto {
  user: MeDto | null;
}

export interface SignupInput {
  handle: string;
  displayName: string;
  password: string;
}

export interface LoginInput {
  handle: string;
  password: string;
}

export interface LikeStateDto {
  likeCount: number;
  likedByMe: boolean;
}

export interface ProfileInput {
  displayName: string;
  bio: string;
}
