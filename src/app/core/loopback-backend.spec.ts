import { HttpRequest } from '@angular/common/http';
import { REQUEST, REQUEST_CONTEXT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { lastValueFrom, toArray } from 'rxjs';
import { LoopbackBackend, isSameOrigin, toLoopbackUrl } from './loopback-backend';

describe('loopback helpers', () => {
  it('sends a request to the loopback origin, keeping path and query', () => {
    expect(toLoopbackUrl('http://localhost:4400/api/posts?page=2', 'http://127.0.0.1:4000')).toBe(
      'http://127.0.0.1:4000/api/posts?page=2',
    );
  });

  it('recognizes same-origin requests, which are the only ones that get the cookie', () => {
    expect(isSameOrigin('http://localhost:4400/api/me', 'http://localhost:4400')).toBe(true);
    expect(isSameOrigin('https://example.com/api/me', 'http://localhost:4400')).toBe(false);
    expect(isSameOrigin('http://localhost:4401/api/me', 'http://localhost:4400')).toBe(false);
  });
});

describe('LoopbackBackend', () => {
  const fetchMock = vi.fn<typeof fetch>();

  function setup(request: Request | null, loopbackOrigin?: string) {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    TestBed.configureTestingModule({
      providers: [
        LoopbackBackend,
        { provide: REQUEST, useValue: request },
        { provide: REQUEST_CONTEXT, useValue: loopbackOrigin ? { loopbackOrigin } : null },
      ],
    });
    return TestBed.inject(LoopbackBackend);
  }

  async function send(backend: LoopbackBackend, url: string) {
    await lastValueFrom(backend.handle(new HttpRequest('GET', url)).pipe(toArray()));
    const [calledUrl, init] = fetchMock.mock.calls[0];
    return { url: String(calledUrl), cookie: new Headers(init?.headers).get('cookie') };
  }

  const visitor = (cookie?: string) =>
    new Request('http://localhost:4400/', { headers: cookie ? { cookie } : {} });

  afterEach(() => vi.unstubAllGlobals());

  it('rewrites a same-origin request to the loopback origin and forwards the cookie', async () => {
    const backend = setup(visitor('sid=x'), 'http://127.0.0.1:4000');

    expect(await send(backend, 'http://localhost:4400/api/me?a=1')).toEqual({
      url: 'http://127.0.0.1:4000/api/me?a=1',
      cookie: 'sid=x',
    });
  });

  it('forwards the cookie without rewriting when there is no loopback origin', async () => {
    const backend = setup(visitor('sid=x'));

    expect(await send(backend, 'http://localhost:4400/api/me')).toEqual({
      url: 'http://localhost:4400/api/me',
      cookie: 'sid=x',
    });
  });

  it('treats a relative URL as same-origin', async () => {
    const backend = setup(visitor('sid=x'), 'http://127.0.0.1:4000');

    expect(await send(backend, '/api/me')).toEqual({
      url: 'http://127.0.0.1:4000/api/me',
      cookie: 'sid=x',
    });
  });

  it('sends a cross-origin request untouched, without the cookie', async () => {
    const backend = setup(visitor('sid=x'), 'http://127.0.0.1:4000');

    expect(await send(backend, 'https://example.com/x')).toEqual({
      url: 'https://example.com/x',
      cookie: null,
    });
  });

  it('sends no cookie when the visitor has none', async () => {
    const backend = setup(visitor(), 'http://127.0.0.1:4000');

    expect((await send(backend, 'http://localhost:4400/api/me')).cookie).toBeNull();
  });

  it('passes the request through unchanged without a server request', async () => {
    const backend = setup(null, 'http://127.0.0.1:4000');

    expect(await send(backend, 'http://localhost:4400/api/me')).toEqual({
      url: 'http://localhost:4400/api/me',
      cookie: null,
    });
  });
});
