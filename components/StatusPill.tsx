export function StatusPill({ status, late }: { status: string; late?: boolean | null }) {
  if (status === "signed") {
    return late ? <span className="pill bg-amber-100 text-amber-800">Late</span> : <span className="pill bg-emerald-100 text-emerald-800">Signed</span>;
  }
  if (status === "excused") return <span className="pill bg-sky-100 text-sky-800">Excused</span>;
  if (status === "absent") return <span className="pill bg-red-100 text-red-800">Absent</span>;
  return <span className="pill bg-slate-100 text-slate-700">Not signed</span>;
}
