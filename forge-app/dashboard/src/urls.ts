// Pure URL helpers, separate from the bridge so they can be tested in Node.

/** Only `https:` URLs may be opened. Everything else is refused. */
export function isSafeUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** A readable host for display, e.g. "bitbucket.org". */
export function linkHost(url: string | null | undefined): string {
  if (!isSafeUrl(url)) return 'Not yet';
  return new URL(url).host;
}
