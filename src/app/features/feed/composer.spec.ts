import { TestBed } from '@angular/core/testing';
import { Subject, of } from 'rxjs';
import type { PostDto } from '../../../shared/dto';
import { ApiService } from '../../core/api.service';
import { Composer } from './composer';

const created: PostDto = {
  id: 99,
  body: 'olá',
  createdAt: '2026-12-02T12:00:00.000Z',
  author: { handle: 'maria', displayName: 'Maria' },
  likeCount: 0,
  likedByMe: false,
};

async function render(createPost = vi.fn(() => of(created))) {
  TestBed.configureTestingModule({
    providers: [{ provide: ApiService, useValue: { createPost } }],
  });
  const fixture = TestBed.createComponent(Composer);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const textarea = el.querySelector('textarea');
  const button = el.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (!textarea || !button) throw new Error('missing composer controls');
  const type = async (value: string) => {
    textarea.value = value;
    textarea.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };
  return { fixture, el, button, type, createPost };
}

describe('Composer', () => {
  it('counts the remaining characters and enables publishing only with text', async () => {
    const { el, button, type } = await render();
    expect(el.querySelector('.counter')?.textContent?.trim()).toBe('280');
    expect(button.disabled).toBe(true);

    await type('   ');
    expect(button.disabled).toBe(true);

    await type('olá');
    expect(el.querySelector('.counter')?.textContent?.trim()).toBe('277');
    expect(button.disabled).toBe(false);
  });

  it('publishes, clears the field and emits the post', async () => {
    const { fixture, el, type, createPost } = await render();
    const posted = vi.fn();
    fixture.componentInstance.posted.subscribe(posted);

    await type('olá');
    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(createPost).toHaveBeenCalledWith('olá');
    expect(posted).toHaveBeenCalledWith(created);
    expect(el.querySelector('textarea')?.value).toBe('');
  });

  it('locks the textarea while the post is pending', async () => {
    const response = new Subject<PostDto>();
    const { fixture, el, type } = await render(vi.fn(() => response));
    const textarea = el.querySelector('textarea');

    await type('olá');
    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(textarea?.readOnly).toBe(true);

    response.error(new Error('offline'));
    await fixture.whenStable();
    expect(textarea?.readOnly).toBe(false);
  });
});
