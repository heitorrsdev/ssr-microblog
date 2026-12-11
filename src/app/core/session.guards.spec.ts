import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  Router,
  provideRouter,
  type ActivatedRouteSnapshot,
  type RouterStateSnapshot,
  type UrlTree,
} from '@angular/router';
import type { MeDto } from '../../shared/dto';
import { authGuard, guestGuard } from './session.guards';
import { SessionStore } from './session.store';

const maria: MeDto = { handle: 'maria', displayName: 'Maria', bio: '' };

function run(guard: typeof authGuard, user: MeDto | null, url = '/configuracoes') {
  TestBed.configureTestingModule({
    providers: [provideRouter([]), { provide: SessionStore, useValue: { user: signal(user) } }],
  });
  const result = TestBed.runInInjectionContext(() =>
    guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
  );
  return typeof result === 'boolean'
    ? result
    : TestBed.inject(Router).serializeUrl(result as UrlTree);
}

describe('session guards', () => {
  it('authGuard lets a logged-in user in', () => {
    expect(run(authGuard, maria)).toBe(true);
  });

  it('authGuard sends a visitor to the login page with the way back', () => {
    expect(run(authGuard, null)).toBe('/entrar?next=%2Fconfiguracoes');
  });

  it('guestGuard lets a visitor in', () => {
    expect(run(guestGuard, null, '/entrar')).toBe(true);
  });

  it('guestGuard sends a logged-in user to the feed', () => {
    expect(run(guestGuard, maria, '/entrar')).toBe('/feed');
  });
});
