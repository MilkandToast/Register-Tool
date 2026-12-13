import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { IDLE_COOKIE, IDLE_MS } from "@/lib/idle";

// Target of the links in sign-up and password-reset emails.
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const code = searchParams.get("code");
  const next = searchParams.get("next");
  // only allow same-site relative redirects
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";

  const supabase = await createClient();
  let failed = true;
  if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    failed = !!error;
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    failed = !!error;
  }

  if (failed) {
    return NextResponse.redirect(new URL("/login?error=link", request.url));
  }
  const target = type === "recovery" ? "/reset-password" : safeNext;
  const res = NextResponse.redirect(new URL(target, request.url));
  // a fresh sign-in from an email link counts as activity
  res.cookies.set(IDLE_COOKIE, String(Date.now()), {
    path: "/",
    maxAge: IDLE_MS / 1000,
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
  });
  return res;
}
