import { Component, inject, input, linkedSignal } from '@angular/core';
import { Router } from '@angular/router';
import { ApiService } from '../core/api.service';
import { SessionStore } from '../core/session.store';

@Component({
  selector: 'app-like-button',
  template: `
    <button
      type="button"
      class="like"
      [attr.aria-pressed]="liked()"
      [attr.aria-label]="'Curtir, ' + count() + (count() === 1 ? ' curtida' : ' curtidas')"
      (click)="toggle()"
    >
      <span aria-hidden="true">{{ liked() ? '♥' : '♡' }}</span> {{ count() }}
    </button>
  `,
})
export class LikeButton {
  readonly postId = input.required<number>();
  readonly likeCount = input.required<number>();
  readonly likedByMe = input.required<boolean>();

  private readonly api = inject(ApiService);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  protected readonly liked = linkedSignal(() => this.likedByMe());
  protected readonly count = linkedSignal(() => this.likeCount());
  private pending = false;

  protected toggle(): void {
    if (!this.session.user()) {
      void this.router.navigate(['/entrar'], { queryParams: { next: this.router.url } });
      return;
    }
    if (this.pending) {
      return;
    }
    const before = { liked: this.liked(), count: this.count() };
    this.show(!before.liked, before.count + (before.liked ? -1 : 1));
    this.pending = true;
    const request = before.liked ? this.api.unlike(this.postId()) : this.api.like(this.postId());
    request.subscribe({
      next: (state) => this.show(state.likedByMe, state.likeCount),
      error: () => {
        this.show(before.liked, before.count);
        this.pending = false;
      },
      complete: () => {
        this.pending = false;
      },
    });
  }

  private show(liked: boolean, count: number): void {
    this.liked.set(liked);
    this.count.set(count);
  }
}
