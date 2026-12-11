import { FetchBackend, HttpRequest } from '@angular/common/http';
import { Injectable, REQUEST, REQUEST_CONTEXT, inject } from '@angular/core';

export function isSameOrigin(url: string, origin: string): boolean {
  return new URL(url, origin).origin === origin;
}

export function toLoopbackUrl(url: string, loopbackOrigin: string): string {
  const target = new URL(url, loopbackOrigin);
  return new URL(target.pathname + target.search, loopbackOrigin).toString();
}

// Server-only. Same-origin calls carry the visitor's cookie so SSR sees their session (ADR 0008),
// and go to the loopback origin because the public one may be unreachable from inside (ADR 0003).
// Running last, after the transfer cache, keeps its keys and its cookie checks unaffected.
@Injectable()
export class LoopbackBackend extends FetchBackend {
  private readonly request = inject(REQUEST, { optional: true });
  private readonly loopbackOrigin = (
    inject(REQUEST_CONTEXT, { optional: true }) as { loopbackOrigin?: string } | null
  )?.loopbackOrigin;

  override handle(req: HttpRequest<unknown>) {
    if (!this.request || !isSameOrigin(req.url, new URL(this.request.url).origin)) {
      return super.handle(req);
    }
    const cookie = this.request.headers.get('cookie');
    return super.handle(
      req.clone({
        url: this.loopbackOrigin ? toLoopbackUrl(req.url, this.loopbackOrigin) : req.url,
        setHeaders: cookie ? { Cookie: cookie } : {},
      }),
    );
  }
}
