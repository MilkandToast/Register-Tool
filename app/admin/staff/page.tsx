import { AdminFrame } from "@/components/admin/AdminFrame";
import { StaffAdmin } from "@/components/admin/StaffAdmin";
import { requireAdmin } from "@/lib/admin-page";
import { createClient } from "@/lib/supabase/server";
import type { ClassRow } from "@/lib/types";

export default async function AdminStaffPage() {
  const { viewer, isSuper } = await requireAdmin();
  const supabase = await createClient();
  const { data: classes } = await supabase.from("classes").select("id, code, name").order("name");
  return (
    <AdminFrame viewer={viewer} isSuper={isSuper} section="staff">
      <StaffAdmin classes={(classes ?? []) as ClassRow[]} isSuper={isSuper} selfId={viewer.userId} />
    </AdminFrame>
  );
}
