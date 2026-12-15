import { redirect } from "next/navigation";
import { AdminPanel } from "@/components/admin/AdminPanel";
import { AppShell } from "@/components/AppShell";
import { Toaster } from "@/components/ui/sonner";
import { requireStaff } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import type { ClassRow } from "@/lib/types";

export default async function AdminPage() {
  const viewer = await requireStaff();
  const isSuper = viewer.roles.includes("super_admin");
  if (!isSuper && !viewer.roles.includes("manager")) redirect("/staff");
  const supabase = await createClient();
  const { data: classes } = await supabase.from("classes").select("id, code, name").order("name");
  return (
    <AppShell viewer={viewer} current="/admin" wide>
      <Toaster />
      <AdminPanel classes={(classes ?? []) as ClassRow[]} isSuper={isSuper} selfId={viewer.userId} />
    </AppShell>
  );
}
