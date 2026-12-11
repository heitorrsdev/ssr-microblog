import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import type { MeDto } from '../../../shared/dto';
import { ApiService } from '../../core/api.service';
import { SessionStore } from '../../core/session.store';
import { SignupPage } from './signup.page';

const maria: MeDto = { handle: 'maria', displayName: 'Maria', bio: '' };

async function render(signup: ApiService['signup'], next?: string) {
  const session = { set: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: ApiService, useValue: { signup } },
      { provide: SessionStore, useValue: session },
    ],
  });
  const fixture = TestBed.createComponent(SignupPage);
  if (next) fixture.componentRef.setInput('next', next);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const type = (selector: string, value: string) => {
    const input = el.querySelector<HTMLInputElement>(selector);
    if (!input) throw new Error(`missing ${selector}`);
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  type('#handle', 'maria');
  type('#displayName', 'Maria');
  type('#password', 'correct-horse');
  return { fixture, el, session, type };
}

describe('SignupPage', () => {
  it('signs up, stores the user and goes to the safe next URL', async () => {
    const signup = vi.fn(() => of(maria));
    const { fixture, el, session } = await render(signup, '/p/48');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(signup).toHaveBeenCalledWith({
      handle: 'maria',
      displayName: 'Maria',
      password: 'correct-horse',
    });
    expect(session.set).toHaveBeenCalledWith(maria);
    expect(navigate).toHaveBeenCalledWith('/p/48');
  });

  it('shows the API error in Portuguese', async () => {
    const error = new HttpErrorResponse({
      status: 409,
      error: { error: { code: 'handle_taken', message: 'x' } },
    });
    const { fixture, el } = await render(vi.fn(() => throwError(() => error)));

    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Esse nome de usuário já está em uso.',
    );
  });

  it('keeps the form invalid for a whitespace-only display name', async () => {
    const { fixture, el, type } = await render(vi.fn());

    type('#displayName', '   ');
    await fixture.whenStable();

    expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
  });
});
