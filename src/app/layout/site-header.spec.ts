import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import type { MeDto } from '../../shared/dto';
import { ApiService } from '../core/api.service';
import { SessionStore } from '../core/session.store';
import { SiteHeader } from './site-header';

const maria: MeDto = { handle: 'maria', displayName: 'Maria', bio: '' };

async function render(user: MeDto | null) {
  const session = { user: signal(user), set: vi.fn() };
  const api = { logout: vi.fn(() => of(undefined)) };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: SessionStore, useValue: session },
      { provide: ApiService, useValue: api },
    ],
  });
  const fixture = TestBed.createComponent(SiteHeader);
  await fixture.whenStable();
  return { el: fixture.nativeElement as HTMLElement, session, api };
}

describe('SiteHeader', () => {
  it('offers login and sign-up to a visitor', async () => {
    const { el } = await render(null);

    expect(el.textContent).toContain('Entrar');
    expect(el.textContent).toContain('Criar conta');
    expect(el.textContent).not.toContain('Sair');
  });

  it('shows the handle and settings to a logged-in user', async () => {
    const { el } = await render(maria);

    expect(el.querySelector('a.me')?.getAttribute('href')).toBe('/u/maria');
    expect(el.textContent).toContain('@maria');
    expect(el.textContent).toContain('Configurações');
  });

  it('logs out, clears the session and reloads the feed', async () => {
    const { el, session, api } = await render(maria);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

    el.querySelector<HTMLButtonElement>('button.logout')?.click();

    expect(api.logout).toHaveBeenCalled();
    expect(session.set).toHaveBeenCalledWith(null);
    expect(navigate).toHaveBeenCalledWith('/feed', { onSameUrlNavigation: 'reload' });
  });
});
