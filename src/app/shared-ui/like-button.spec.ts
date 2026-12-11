import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Subject, of } from 'rxjs';
import type { LikeStateDto, MeDto } from '../../shared/dto';
import { ApiService } from '../core/api.service';
import { SessionStore } from '../core/session.store';
import { LikeButton } from './like-button';

const maria: MeDto = { handle: 'maria', displayName: 'Maria', bio: '' };

async function render(user: MeDto | null, api: Partial<ApiService>, likedByMe = false) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: SessionStore, useValue: { user: signal(user) } },
      { provide: ApiService, useValue: api },
    ],
  });
  const fixture = TestBed.createComponent(LikeButton);
  fixture.componentRef.setInput('postId', 7);
  fixture.componentRef.setInput('likeCount', 2);
  fixture.componentRef.setInput('likedByMe', likedByMe);
  await fixture.whenStable();
  const button = (fixture.nativeElement as HTMLElement).querySelector('button');
  if (!button) throw new Error('missing button');
  return { fixture, button };
}

describe('LikeButton', () => {
  it('shows the count and the pressed state', async () => {
    const { button } = await render(maria, {}, true);

    expect(button.textContent).toContain('2');
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });

  it('sends a visitor to the login page and back', async () => {
    const { button } = await render(null, {});
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    button.click();

    expect(navigate).toHaveBeenCalledWith(['/entrar'], { queryParams: { next: '/' } });
  });

  it('updates optimistically and then takes the server state', async () => {
    const response = new Subject<LikeStateDto>();
    const like = vi.fn(() => response);
    const { fixture, button } = await render(maria, { like });

    button.click();
    await fixture.whenStable();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.textContent).toContain('3');

    response.next({ likeCount: 5, likedByMe: true });
    response.complete();
    await fixture.whenStable();
    expect(like).toHaveBeenCalledWith(7);
    expect(button.textContent).toContain('5');
  });

  it('rolls back when the request fails', async () => {
    const response = new Subject<LikeStateDto>();
    const { fixture, button } = await render(maria, { unlike: () => response }, true);

    button.click();
    await fixture.whenStable();
    expect(button.getAttribute('aria-pressed')).toBe('false');

    response.error(new Error('offline'));
    await fixture.whenStable();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.textContent).toContain('2');
  });

  it('ignores clicks while a request is pending', async () => {
    const like = vi.fn(() => new Subject<LikeStateDto>());
    const unlike = vi.fn(() => of());
    const { fixture, button } = await render(maria, { like, unlike });

    button.click();
    button.click();
    await fixture.whenStable();

    expect(like).toHaveBeenCalledTimes(1);
    expect(unlike).not.toHaveBeenCalled();
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });

  it('labels the count in the singular and plural', async () => {
    const { fixture, button } = await render(maria, {});
    expect(button.getAttribute('aria-label')).toBe('Curtir, 2 curtidas');

    fixture.componentRef.setInput('likeCount', 1);
    await fixture.whenStable();

    expect(button.getAttribute('aria-label')).toBe('Curtir, 1 curtida');
  });
});
