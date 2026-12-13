import { redirect } from "next/navigation";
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

// Signed-in user with profile and roles. Redirects to /login if signed out.
// Everyone must have accepted the current privacy policy; pass
// skipPrivacyCheck only on the page where they accept it.
export async function getViewer(opts: { skipPrivacyCheck?: boolean } = {}): Promise<Viewer> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: roles }, { data: aal }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    supabase.from("user_roles").select("role").eq("user_id", user.id),
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
  ]);

  // after an admin set a temporary password
  if ((profile as Profile | null)?.must_change_password) redirect("/reset-password?temporary=1");

  if (!opts.skipPrivacyCheck && profile && (profile as Profile).privacy_version !== PRIVACY_VERSION) {
    redirect("/privacy/accept");
  }

  const allRoles = (roles ?? []).map((r) => r.role as AppRole);
  // Staff powers need an active account (the database enforces the same).
  // A pending or deactivated staff member is treated as a plain user, and
  // the student page explains the account status.
  const active = (profile as Profile | null)?.status === "active";
  return {
    userId: user.id,
    email: user.email ?? "",
    profile: (profile as Profile | null) ?? null,
    roles: active ? allRoles : allRoles.filter((r) => r === "student"),
    aal: aal?.currentLevel ?? null,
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
