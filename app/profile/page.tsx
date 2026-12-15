import { AppShell } from "@/components/AppShell";
import { Toaster } from "@/components/ui/sonner";
import { CellphoneForm } from "@/components/CellphoneForm";
import { InternDetailsForm } from "@/components/InternDetailsForm";
import { getViewer } from "@/lib/session";

export default async function ProfilePage() {
  const viewer = await getViewer();
  const p = viewer.profile;
  const intern = p?.participant_type === "intern";
  return (
    <AppShell viewer={viewer} current="/profile">
      <Toaster />
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">My profile</h1>
      <div className="card space-y-4">
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-slate-500">Name</dt><dd className="font-medium">{p?.first_name || "-"}</dd></div>
          <div><dt className="text-slate-500">Surname</dt><dd className="font-medium">{p?.surname || "-"}</dd></div>
          <div><dt className="text-slate-500">{intern ? "MAN number" : "Employee number"}</dt><dd className="font-medium">{p?.employee_number || "-"}</dd></div>
          <div><dt className="text-slate-500">Email</dt><dd className="font-medium">{viewer.email}</dd></div>
          <div><dt className="text-slate-500">Account status</dt><dd className="font-medium capitalize">{p?.status ?? "-"}</dd></div>
        </dl>
        <p className="text-xs text-slate-500">To correct your name or {intern ? "MAN" : "employee"} number, ask an administrator.</p>
        {intern && p ? <InternDetailsForm profile={p} /> : <CellphoneForm userId={viewer.userId} initial={p?.cellphone ?? ""} />}
      </div>
    </AppShell>
  );
}
