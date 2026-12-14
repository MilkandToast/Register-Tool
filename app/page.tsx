import { redirect } from "next/navigation";
import { getViewer, isStaff } from "@/lib/session";

// Sends each person to the right home page for their role.
export default async function Home() {
  const viewer = await getViewer();
  if (isStaff(viewer)) redirect("/staff");
  if (viewer.profile?.participant_type === "intern") redirect("/intern");
  redirect("/student");
}
