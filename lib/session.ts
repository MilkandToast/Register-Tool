import { redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { PRIVACY_VERSION } from "@/lib/privacy";
import type { AppRole, Profile } from "@/lib/types";

export interface Viewer {
  userId: string;
  email: string;
  profile: Profile | null;
  roles: AppRole[];
  aal: string | null;
}

// One auth check and one round of queries per request, shared by every
// caller in the same render. getClaims() verifies the session JWT (locally
// when the project uses asymmetric signing keys, otherwise with one call to
// Supabase Auth) and gives the two-step sign-in level without an extra call.
const loadViewer = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) redirect("/login");
  const userId = claims.sub;

  const [{ data: profile }, { data: roles }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
    supabase.from("user_roles").select("role").eq("user_id", userId),
  ]);
  return {
    userId,
    email: (claims.email as string | undefined) ?? "",
    profile: (profile as Profile | null) ?? null,
    allRoles: (roles ?? []).map((r) => r.role as AppRole),
    aal: (claims.aal as string | undefined) ?? null,
  };
});

// Signed-in user with profile and roles. Redirects to /login if signed out.
// Everyone must have accepted the current privacy policy; pass
// skipPrivacyCheck only on the page where they accept it.
export async function getViewer(opts: { skipPrivacyCheck?: boolean } = {}): Promise<Viewer> {
  const base = await loadViewer();
  const profile = base.profile;
  // after an admin set a temporary password
  if ((profile as Profile | null)?.must_change_password) redirect("/reset-password?temporary=1");

  if (!opts.skipPrivacyCheck && profile && (profile as Profile).privacy_version !== PRIVACY_VERSION) {
    redirect("/privacy/accept");
  }

  const allRoles = base.allRoles;
  // Staff powers need an active account (the database enforces the same).
  // A pending or deactivated staff member is treated as a plain user, and
  // the student page explains the account status.
  const active = (profile as Profile | null)?.status === "active";
  return {
    userId: base.userId,
    email: base.email,
    profile,
    roles: active ? allRoles : allRoles.filter((r) => r === "student"),
    aal: base.aal,
  };
}

export function isStaff(viewer: Viewer): boolean {
  return viewer.roles.some((r) => r === "super_admin" || r === "manager" || r === "facilitator");
}

// Staff pages need two-step sign-in, because the database only grants staff
// access to aal2 sessions.
export async function requireStaff(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!isStaff(viewer)) redirect("/");
  if (viewer.aal !== "aal2") redirect("/mfa");
  return viewer;
}
