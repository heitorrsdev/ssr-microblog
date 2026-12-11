import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import type { MeDto } from '../../../shared/dto';
import { ApiService } from '../../core/api.service';
import { SessionStore } from '../../core/session.store';
import { LoginPage } from './login.page';

const maria: MeDto = { handle: 'maria', displayName: 'Maria', bio: '' };

async function render(login: ApiService['login'], next?: string) {
  const session = { set: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: ApiService, useValue: { login } },
      { provide: SessionStore, useValue: session },
    ],
  });
  const fixture = TestBed.createComponent(LoginPage);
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
  type('#password', 'correct-horse');
  return { fixture, el, session };
}

describe('LoginPage', () => {
  it('logs in, stores the user and goes to the safe next URL', async () => {
    const login = vi.fn(() => of(maria));
    const { fixture, el, session } = await render(login, '/p/48');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(login).toHaveBeenCalledWith({ handle: 'maria', password: 'correct-horse' });
    expect(session.set).toHaveBeenCalledWith(maria);
    expect(navigate).toHaveBeenCalledWith('/p/48');
  });

  it('shows the API error in Portuguese', async () => {
    const error = new HttpErrorResponse({
      status: 401,
      error: { error: { code: 'invalid_credentials', message: 'x' } },
    });
    const { fixture, el } = await render(vi.fn(() => throwError(() => error)));

    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Usuário ou senha inválidos.',
    );
  });

  it('re-enables the button after an error', async () => {
    const error = new HttpErrorResponse({
      status: 401,
      error: { error: { code: 'invalid_credentials', message: 'x' } },
    });
    const { fixture, el } = await render(vi.fn(() => throwError(() => error)));

    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
  });
});
