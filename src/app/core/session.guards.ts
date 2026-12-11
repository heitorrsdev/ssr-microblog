import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { SessionStore } from './session.store';

export const authGuard: CanActivateFn = (_route, state) =>
  inject(SessionStore).user()
    ? true
    : inject(Router).createUrlTree(['/entrar'], { queryParams: { next: state.url } });

export const guestGuard: CanActivateFn = () =>
  inject(SessionStore).user() ? inject(Router).parseUrl('/feed') : true;
