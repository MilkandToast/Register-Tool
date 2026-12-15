import { AdminFrame } from "@/components/admin/AdminFrame";
import { StudentsAdmin } from "@/components/admin/StudentsAdmin";
import { requireAdmin } from "@/lib/admin-page";
import { createClient } from "@/lib/supabase/server";
import type { ClassRow } from "@/lib/types";

export default async function AdminStudentsPage() {
  const { viewer, isSuper } = await requireAdmin();
  const supabase = await createClient();
  const { data: classes } = await supabase.from("classes").select("id, code, name").order("name");
  return (
    <AdminFrame viewer={viewer} isSuper={isSuper} section="students">
      <StudentsAdmin classes={(classes ?? []) as ClassRow[]} isSuper={isSuper} />
    </AdminFrame>
  );
}
