const FALLBACK = '/feed';

export function safeNext(value: string | null | undefined): string {
  if (!value?.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return FALLBACK;
  }
  return value;
}
