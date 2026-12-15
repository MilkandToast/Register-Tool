import { AdminFrame } from "@/components/admin/AdminFrame";
import { InternsAdmin } from "@/components/admin/InternsAdmin";
import { requireAdmin } from "@/lib/admin-page";

export default async function AdminInternsPage() {
  const { viewer, isSuper } = await requireAdmin();
  return (
    <AdminFrame viewer={viewer} isSuper={isSuper} section="interns">
      <InternsAdmin isSuper={isSuper} />
    </AdminFrame>
  );
}
