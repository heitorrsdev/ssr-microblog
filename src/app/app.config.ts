import { provideHttpClient, withFetch } from '@angular/common/http';
import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideClientHydration, withHttpTransferCacheOptions } from '@angular/platform-browser';
import {
  provideRouter,
  withComponentInputBinding,
  withNavigationErrorHandler,
} from '@angular/router';
import { handleNavigationError } from './core/navigation-error';
import { SessionStore } from './core/session.store';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      withNavigationErrorHandler(handleNavigationError),
    ),
    provideHttpClient(withFetch()),
    // Incremental hydration is already enabled by default in Angular 22. Logged-in API responses are
    // private, no-store, and so is the HTML that carries them, so transferring them is safe (ADR 0008).
    provideClientHydration(withHttpTransferCacheOptions({ includeNonCacheableRequests: true })),
    provideAppInitializer(() => inject(SessionStore).init()),
  ],
};
