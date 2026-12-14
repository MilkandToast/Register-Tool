import { AppShell } from "@/components/AppShell";
import { HistoryBrowser } from "@/components/HistoryBrowser";
import { requireStaff } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import type { ClassRow } from "@/lib/types";

export default async function HistoryPage() {
  const viewer = await requireStaff();
  const supabase = await createClient();
  const [{ data: classes }, { data: access }] = await Promise.all([
    supabase.from("classes").select("id, code, name").order("name"),
    supabase.from("facilitator_class_access").select("class_id").eq("facilitator_id", viewer.userId),
  ]);
  const isSuper = viewer.roles.includes("super_admin");
  const own = new Set((access ?? []).map((a) => a.class_id as string));
  const manageable = (classes ?? []).filter((c) => isSuper || own.has(c.id)).map((c) => c.id as string);
  return (
    <AppShell viewer={viewer} wide>
      <HistoryBrowser classes={(classes ?? []) as ClassRow[]} manageable={manageable} isSuper={isSuper} />
    </AppShell>
  );
}
