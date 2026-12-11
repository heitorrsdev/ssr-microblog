import { safeNext } from './safe-next';

describe('safeNext', () => {
  it('keeps an internal path with its query', () => {
    expect(safeNext('/p/48?x=1')).toBe('/p/48?x=1');
  });

  it.each([
    undefined,
    null,
    '',
    'https://evil.example',
    '//evil.example',
    '/\\evil.example',
    'feed',
    ['/a', '/b'],
  ])('falls back to /feed for %s', (value) => {
    expect(safeNext(value)).toBe('/feed');
  });
});
