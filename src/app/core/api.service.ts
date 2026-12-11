import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  LikeStateDto,
  LoginInput,
  MeDto,
  Page,
  PostDto,
  ProfileInput,
  SessionDto,
  SignupInput,
  UserDto,
} from '../../shared/dto';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  listPosts(page: number) {
    return this.http.get<Page<PostDto>>('/api/posts', { params: { page } });
  }

  getPost(id: number) {
    return this.http.get<PostDto>(`/api/posts/${id}`);
  }

  getUser(handle: string) {
    return this.http.get<UserDto>(`/api/users/${encodeURIComponent(handle)}`);
  }

  listUserPosts(handle: string, page: number) {
    return this.http.get<Page<PostDto>>(`/api/users/${encodeURIComponent(handle)}/posts`, {
      params: { page },
    });
  }

  me() {
    return this.http.get<SessionDto>('/api/me', { transferCache: false });
  }

  signup(input: SignupInput) {
    return this.http.post<MeDto>('/api/auth/signup', input);
  }

  login(input: LoginInput) {
    return this.http.post<MeDto>('/api/auth/login', input);
  }

  logout() {
    return this.http.post<void>('/api/auth/logout', null);
  }

  updateProfile(input: ProfileInput) {
    return this.http.patch<MeDto>('/api/me', input);
  }

  createPost(body: string) {
    return this.http.post<PostDto>('/api/posts', { body });
  }

  deletePost(id: number) {
    return this.http.delete<void>(`/api/posts/${id}`);
  }

  like(id: number) {
    return this.http.put<LikeStateDto>(`/api/posts/${id}/like`, null);
  }

  unlike(id: number) {
    return this.http.delete<LikeStateDto>(`/api/posts/${id}/like`);
  }
}
