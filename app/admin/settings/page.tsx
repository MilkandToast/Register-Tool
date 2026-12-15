import { AdminFrame } from "@/components/admin/AdminFrame";
import { SettingsAdmin } from "@/components/admin/SettingsAdmin";
import { StorageMeter } from "@/components/admin/StorageMeter";
import { requireAdmin } from "@/lib/admin-page";

export default async function AdminSettingsPage() {
  const { viewer, isSuper } = await requireAdmin();
  return (
    <AdminFrame viewer={viewer} isSuper={isSuper} section="settings">
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <SettingsAdmin isSuper={isSuper} />
        <StorageMeter />
      </div>
    </AdminFrame>
  );
}
