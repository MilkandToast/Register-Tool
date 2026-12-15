import { redirect } from "next/navigation";

// Old address: Admin opens on Students.
export default function AdminPage() {
  redirect("/admin/students");
}
