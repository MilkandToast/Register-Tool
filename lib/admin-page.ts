import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/session";

// Admin pages are for the super admin (changes) and managers (read only).
export async function requireAdmin() {
  const viewer = await requireStaff();
  const isSuper = viewer.roles.includes("super_admin");
  if (!isSuper && !viewer.roles.includes("manager")) redirect("/staff");
  return { viewer, isSuper };
}
