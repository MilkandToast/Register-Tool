"use client";

import { useEffect, useState } from "react";
import { isValidMentorName } from "@/lib/intern";
import { createClient } from "@/lib/supabase/client";
import type { Profile, Region } from "@/lib/types";
import { toast } from "sonner";

// An intern keeps their own region, location, department and manager or
// mentor's name up to date. Days already signed keep the old details.
export function InternDetailsForm({ profile }: { profile: Profile }) {
  const [regions, setRegions] = useState<Region[]>([]);
  const [f, setF] = useState({
    region: profile.region_id ?? "",
    location: profile.work_location ?? "",
    department: profile.department ?? "",
    mentor: profile.mentor_name ?? "",
  });
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const field = (key: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [key]: e.target.value });

  useEffect(() => {
    createClient()
      .from("regions")
      .select("id, name, sort_order, active")
      .order("sort_order")
      .then(({ data }) => setRegions((data ?? []) as Region[]));
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.region || !f.location.trim() || !f.department.trim()) return setMsg({ kind: "error", text: "Region, location and department are needed." });
    if (!isValidMentorName(f.mentor)) return setMsg({ kind: "error", text: "Type your manager or mentor's name, not their MAN number." });
    setBusy(true);
    const { error } = await createClient().rpc("update_intern_details", {
      p_user_id: profile.id,
      p_region_id: f.region,
      p_work_location: f.location,
      p_department: f.department,
      p_mentor_name: f.mentor,
    });
    setBusy(false);
    if (error) return setMsg({ kind: "error", text: error.message });
    setMsg(null);
    toast.success("Work details saved.");
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <h2 className="font-semibold">Work details</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="region">Region</label>
          <select id="region" className="input" value={f.region} onChange={field("region")}>
            {regions.length === 0 && <option value={f.region}>Loading...</option>}
            {regions.filter((r) => r.active || r.id === f.region).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="loc">Location</label>
          <input id="loc" className="input" maxLength={100} value={f.location} onChange={field("location")} />
        </div>
        <div>
          <label className="label" htmlFor="dept">Department</label>
          <input id="dept" className="input" maxLength={100} value={f.department} onChange={field("department")} />
        </div>
        <div>
          <label className="label" htmlFor="mentor">Manager or mentor&apos;s name</label>
          <input id="mentor" className="input" maxLength={100} value={f.mentor} onChange={field("mentor")} />
        </div>
      </div>
      <button className="btn-primary" disabled={busy}>{busy ? "Saving..." : "Save work details"}</button>
      {msg && <p className={msg.kind === "ok" ? "alert-success" : "alert-error"}>{msg.text}</p>}
    </form>
  );
}
