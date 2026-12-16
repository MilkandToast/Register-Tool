// Browser safety settings sent with every page.
// - frame-ancestors / X-Frame-Options: never show the app inside another
//   website, which stops "clickjacking" (hidden-button tricks).
// - nosniff: browsers must not guess file types.
// - Referrer-Policy: other sites only see our domain, not full page addresses.
// - Permissions-Policy: camera and microphone off. Location stays on for this
//   site only, because signing in class and the Settings page use it.
export const SECURITY_HEADERS: { key: string; value: string }[] = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
];
