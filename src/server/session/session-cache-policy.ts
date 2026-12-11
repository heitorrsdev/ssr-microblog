export function applySessionCachePolicy(response: Response, hasSessionCookie: boolean): Response {
  const headers = new Headers(response.headers);
  headers.append('Vary', 'Cookie');
  if (hasSessionCookie) {
    headers.set('Cache-Control', 'private, no-store');
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
