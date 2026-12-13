import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { IDLE_COOKIE, IDLE_MS, isIdle } from "@/lib/idle";

// Pages anyone may open without signing in.
const PUBLIC_PATHS = ["/login", "/signup", "/forgot-password", "/auth", "/privacy"];

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // Refreshes the session cookie and verifies the JWT. Do not remove.
  // getClaims() checks the signature locally when the project uses
  // asymmetric JWT keys, so most page loads skip a round trip to Auth.
  const { data } = await supabase.auth.getClaims();
  let user = data?.claims?.sub ? data.claims : null;

  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + "/"));

  // Idle sign-out. /auth/* links (password reset, sign out) start or end a
  // session themselves, so they don't need recent activity.
  let timedOut = false;
  if (user && !path.startsWith("/auth/") && isIdle(request.cookies.get(IDLE_COOKIE)?.value)) {
    await supabase.auth.signOut({ scope: "local" });
    user = null;
    timedOut = true;
  }
  if (user) {
    response.cookies.set(IDLE_COOKIE, String(Date.now()), {
      path: "/",
      maxAge: IDLE_MS / 1000,
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
    });
  }
  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = timedOut ? "?timeout=1" : "";
    const redirect = NextResponse.redirect(url);
    // carry over the cleared session cookies
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
