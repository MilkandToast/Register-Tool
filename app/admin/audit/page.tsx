import { AdminFrame } from "@/components/admin/AdminFrame";
import { AuditLog } from "@/components/admin/AuditLog";
import { requireAdmin } from "@/lib/admin-page";

export default async function AdminAuditPage() {
  const { viewer, isSuper } = await requireAdmin();
  return (
    <AdminFrame viewer={viewer} isSuper={isSuper} section="audit">
      <AuditLog />
    </AdminFrame>
  );
}
