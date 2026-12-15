import { AppShell } from "@/components/AppShell";
import { Toaster } from "@/components/ui/sonner";
import { HistoryBrowser } from "@/components/HistoryBrowser";
import { requireStaff } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import type { ClassRow, Region } from "@/lib/types";

export default async function HistoryPage() {
  const viewer = await requireStaff();
  const supabase = await createClient();
  const isSuper = viewer.roles.includes("super_admin");
  // only the super admin and the manager see interns
  const seesInterns = isSuper || viewer.roles.includes("manager");
  const [{ data: classes }, { data: access }, { data: regions }] = await Promise.all([
    supabase.from("classes").select("id, code, name").order("name"),
    supabase.from("facilitator_class_access").select("class_id").eq("facilitator_id", viewer.userId),
    seesInterns
      ? supabase.from("regions").select("id, name, sort_order, active").order("sort_order")
      : Promise.resolve({ data: [] }),
  ]);
  const own = new Set((access ?? []).map((a) => a.class_id as string));
  const manageable = (classes ?? []).filter((c) => isSuper || own.has(c.id)).map((c) => c.id as string);
  return (
    <AppShell viewer={viewer} current="/staff/history" wide>
      <Toaster />
      <HistoryBrowser classes={(classes ?? []) as ClassRow[]} manageable={manageable} isSuper={isSuper} regions={(regions ?? []) as Region[]} />
    </AppShell>
  );
}
