// Only same-site paths may follow a sign-in link. Browsers treat "\" like
// "/", so "/\evil.site" would leave the site; reject backslashes, control
// characters and anything that resolves to another origin.
export function safeRedirectPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(next)) return "/";
  const base = "https://app.invalid";
  const url = new URL(next, base);
  return url.origin === base ? url.pathname + url.search + url.hash : "/";
}
