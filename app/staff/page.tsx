import { AppShell } from "@/components/AppShell";
import { StaffDashboard } from "@/components/StaffDashboard";
import { requireStaff } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import type { ClassRow } from "@/lib/types";

export default async function StaffPage() {
  const viewer = await requireStaff();
  const supabase = await createClient();
  const [{ data: classes }, { data: access }] = await Promise.all([
    supabase.from("classes").select("id, code, name").eq("active", true).order("name"),
    supabase.from("facilitator_class_access").select("class_id").eq("facilitator_id", viewer.userId),
  ]);
  const isSuper = viewer.roles.includes("super_admin");
  const own = new Set((access ?? []).map((a) => a.class_id as string));
  // Super admin can run any class; facilitators only their own; manager none.
  const manageable = (classes ?? []).filter((c) => isSuper || own.has(c.id)).map((c) => c.id as string);
  // Facilitators (including a super admin who also facilitates) start on their own class.
  const sorted = [...((classes ?? []) as ClassRow[])].sort((a, b) => Number(own.has(b.id)) - Number(own.has(a.id)));

  return (
    <AppShell viewer={viewer} current="/staff" wide>
      <StaffDashboard classes={sorted} manageable={manageable} />
    </AppShell>
  );
}
