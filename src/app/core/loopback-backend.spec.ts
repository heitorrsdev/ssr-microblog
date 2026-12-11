import { isSameOrigin, toLoopbackUrl } from './loopback-backend';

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
