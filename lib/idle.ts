// Idle sign-out: anyone signed in is logged out after this long with no
// activity, including when they close the browser and come back later.
export const IDLE_MS = 5 * 60 * 1000;
export const IDLE_COOKIE = "tcm_last_active";

/** True when the last-activity cookie value is missing, unreadable or too old. */
export function isIdle(value: string | undefined, now = Date.now()): boolean {
  if (!value) return true;
  const last = Number(value);
  if (!Number.isFinite(last)) return true;
  return now - last > IDLE_MS;
}

/** Records activity now. Browser only. The cookie also expires on its own. */
export function markActive(now = Date.now()) {
  const secure = location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${IDLE_COOKIE}=${now}; path=/; max-age=${IDLE_MS / 1000}; samesite=lax${secure}`;
}

/** Last activity from the cookie, shared by every tab. Browser only. */
export function lastActive(): string | undefined {
  return document.cookie
    .split("; ")
    .find((c) => c.startsWith(IDLE_COOKIE + "="))
    ?.split("=")[1];
}
