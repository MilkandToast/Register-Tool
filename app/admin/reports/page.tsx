import { AdminFrame } from "@/components/admin/AdminFrame";
import { InternReports } from "@/components/admin/InternReports";
import { requireAdmin } from "@/lib/admin-page";

export default async function AdminReportsPage() {
  const { viewer, isSuper } = await requireAdmin();
  return (
    <AdminFrame viewer={viewer} isSuper={isSuper} section="reports">
      <InternReports isSuper={isSuper} />
    </AdminFrame>
  );
}
