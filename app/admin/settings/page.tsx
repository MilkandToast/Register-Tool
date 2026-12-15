import { AdminFrame } from "@/components/admin/AdminFrame";
import { SettingsAdmin } from "@/components/admin/SettingsAdmin";
import { StorageMeter } from "@/components/admin/StorageMeter";
import { requireAdmin } from "@/lib/admin-page";

export default async function AdminSettingsPage() {
  const { viewer, isSuper } = await requireAdmin();
  return (
    <AdminFrame viewer={viewer} isSuper={isSuper} section="settings">
      <div className="space-y-4">
        <StorageMeter />
        <SettingsAdmin isSuper={isSuper} />
      </div>
    </AdminFrame>
  );
}
