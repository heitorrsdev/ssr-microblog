export interface LoginLimiter {
  retryAfterSeconds(key: string): number;
  hit(key: string): void;
  reset(key: string): void;
}

export interface LoginLimiterOptions {
  maxFailures?: number;
  windowMs?: number;
  now?: () => number;
}

interface FailureWindow {
  failures: number;
  resetAt: number;
}

const MAX_KEYS = 10_000;

export function createLoginLimiter({
  maxFailures = 5,
  windowMs = 15 * 60_000,
  now = Date.now,
}: LoginLimiterOptions = {}): LoginLimiter {
  const windows = new Map<string, FailureWindow>();

  function active(key: string): FailureWindow | undefined {
    const window = windows.get(key);
    if (window && window.resetAt <= now()) {
      windows.delete(key);
      return undefined;
    }
    return window;
  }

  function pruneExpired(): void {
    for (const [key, window] of windows) {
      if (window.resetAt <= now()) windows.delete(key);
    }
  }

  return {
    retryAfterSeconds(key) {
      const window = active(key);
      return window && window.failures >= maxFailures
        ? Math.ceil((window.resetAt - now()) / 1000)
        : 0;
    },

    hit(key) {
      const window = active(key);
      if (window) {
        window.failures += 1;
        return;
      }
      if (windows.size >= MAX_KEYS) pruneExpired();
      windows.set(key, { failures: 1, resetAt: now() + windowMs });
    },

    reset(key) {
      windows.delete(key);
    },
  };
}
