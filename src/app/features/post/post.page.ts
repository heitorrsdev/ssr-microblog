import { Component, computed, effect, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { PostDto } from '../../../shared/dto';
import { SeoService } from '../../core/seo.service';
import { SessionStore } from '../../core/session.store';
import { excerpt } from '../../core/text';
import { AuthorPosts } from '../../shared-ui/author-posts';
import { PostCard } from '../../shared-ui/post-card';
import { DeletePostButton } from './delete-post-button';

@Component({
  selector: 'app-post-page',
  imports: [PostCard, AuthorPosts, RouterLink, DeletePostButton],
  template: `
    @if (post(); as current) {
      <h1>Post de {{ current.author.displayName }}</h1>
      <app-post-card [post]="current" />
      @if (isOwner()) {
        <div class="owner-actions">
          <app-delete-post-button [postId]="current.id" (deleted)="onDeleted()" />
        </div>
      }
      @defer (on viewport; hydrate on viewport) {
        <app-author-posts [handle]="current.author.handle" [exceptId]="current.id" />
      } @placeholder {
        <p class="placeholder">Mais posts do autor…</p>
      }
    } @else {
      <h1>Post não encontrado</h1>
      <a routerLink="/feed">Voltar ao feed</a>
    }
  `,
})
export class PostPage {
  readonly post = input.required<PostDto | null>();
  private readonly seo = inject(SeoService);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  protected readonly isOwner = computed(() => {
    const user = this.session.user();
    return !!user && user.handle === this.post()?.author.handle;
  });

  protected onDeleted(): void {
    void this.router.navigateByUrl('/feed');
  }

  constructor() {
    effect(() => {
      const current = this.post();
      if (!current) {
        this.seo.set({
          title: 'Post não encontrado',
          description: 'Post não encontrado.',
          noindex: true,
        });
        return;
      }
      this.seo.set({
        title: `Post de ${current.author.displayName}`,
        description: excerpt(current.body, 160),
        path: `/p/${current.id}`,
        type: 'article',
      });
    });
  }
}
