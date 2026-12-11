import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, REQUEST, TransferState, makeStateKey } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { MeDto } from '../../shared/dto';
import { SessionStore } from './session.store';

const maria: MeDto = { handle: 'maria', displayName: 'Maria Souza', bio: '' };
const SESSION_KEY = makeStateKey<MeDto | null>('session');

function setUp(platform: 'server' | 'browser', request: Request | null = null) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: PLATFORM_ID, useValue: platform },
      { provide: REQUEST, useValue: request },
    ],
  });
  return {
    store: TestBed.inject(SessionStore),
    http: TestBed.inject(HttpTestingController),
    state: TestBed.inject(TransferState),
  };
}

describe('SessionStore', () => {
  it('on the server, loads the user and hands it to the browser through TransferState', async () => {
    const { store, http, state } = setUp('server', new Request('http://localhost/feed'));
    const init = store.init();
    http.expectOne('/api/me').flush({ user: maria });
    await init;

    expect(store.user()).toEqual(maria);
    expect(state.get(SESSION_KEY, null)).toEqual(maria);
  });

  it('on the server, treats an API failure as anonymous', async () => {
    const { store, http } = setUp('server', new Request('http://localhost/feed'));
    const init = store.init();
    http.expectOne('/api/me').flush(null, { status: 500, statusText: 'Error' });
    await init;

    expect(store.user()).toBeNull();
  });

  it('while prerendering (no request), does not call the API', async () => {
    const { store, http, state } = setUp('server');
    await store.init();

    http.expectNone('/api/me');
    expect(state.hasKey(SESSION_KEY)).toBe(false);
  });

  it('in the browser, reuses the user rendered by the server without calling the API', async () => {
    const { store, http, state } = setUp('browser');
    state.set(SESSION_KEY, maria);
    await store.init();

    http.expectNone('/api/me');
    expect(store.user()).toEqual(maria);
  });

  it('in the browser on a prerendered page, fetches the user only after the app is stable', async () => {
    const { store, http } = setUp('browser');
    await store.init();
    expect(store.user()).toBeNull();

    const req = await vi.waitFor(() => http.expectOne('/api/me'));
    req.flush({ user: maria });

    await vi.waitFor(() => expect(store.user()).toEqual(maria));
  });

  it('set replaces the user', () => {
    const { store } = setUp('browser');
    store.set(maria);

    expect(store.user()).toEqual(maria);
  });
});
