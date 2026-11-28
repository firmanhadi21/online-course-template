const DEFAULT_RETURN_TO = '/learn';

export function getSafeReturnTo(
  search: string,
  origin: string = window.location.origin,
): string {
  const requested = new URLSearchParams(search).get('returnTo');
  if (
    !requested ||
    requested.includes('\\') ||
    /%5c/i.test(requested) ||
    /[\u0000-\u001f\u007f]/.test(requested)
  ) {
    return DEFAULT_RETURN_TO;
  }

  try {
    const resolved = new URL(requested, origin);
    if (resolved.origin !== origin) return DEFAULT_RETURN_TO;
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return DEFAULT_RETURN_TO;
  }
}