import { Component, effect, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import type { Page, PostDto } from '../../../shared/dto';
import { SeoService } from '../../core/seo.service';
import { SessionStore } from '../../core/session.store';
import { Pagination } from '../../shared-ui/pagination';
import { PostCard } from '../../shared-ui/post-card';
import { Composer } from './composer';

@Component({
  selector: 'app-feed-page',
  imports: [PostCard, Pagination, Composer],
  template: `
    <h1>Feed</h1>
    @if (session.user()) {
      <app-composer (posted)="reload()" />
    }
    @for (post of feed().items; track post.id) {
      <app-post-card [post]="post" />
    } @empty {
      <p>Nenhum post nesta página.</p>
    }
    <app-pagination [page]="feed().page" [totalPages]="feed().totalPages" />
  `,
})
export class FeedPage {
  readonly feed = input.required<Page<PostDto>>();
  protected readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly seo = inject(SeoService);

  protected reload(): void {
    void this.router.navigate(['/feed'], { onSameUrlNavigation: 'reload' });
  }

  constructor() {
    effect(() => {
      const { page } = this.feed();
      this.seo.set({
        title: page === 1 ? 'Feed' : `Feed · página ${page}`,
        description: 'Últimos posts do microblog.',
        path: page === 1 ? '/feed' : `/feed?page=${page}`,
      });
    });
  }
}
