"use client";

import { useMemo, useState } from "react";
import { downloadBytes } from "@/lib/exports";
import { formatDate, todayLocal } from "@/lib/format";
import { buildProgrammeXlsx, endedLongAgo, loadProgrammeDays, type ProgrammeDay } from "@/lib/programme";
import { createClient } from "@/lib/supabase/client";
import type { Profile, Programme } from "@/lib/types";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

interface Form {
  id: string | null;
  name: string;
  start: string;
  end: string;
}

// Admin > Interns > Programmes (super admin): create programmes, see which
// ended a while ago, and delete a completed programme in one step after a
// final export. Managers see the list read-only.
export function ProgrammesPanel({
  programmes,
  interns,
  regionName,
  isSuper,
  onChanged,
}: {
  programmes: Programme[];
  interns: Profile[];
  regionName: (id: string | null) => string;
  isSuper: boolean;
  onChanged: (notice: string) => Promise<void>;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  // the delete flow for one programme
  const [deleting, setDeleting] = useState<{ p: Programme; days: ProgrammeDay[]; exported: boolean } | null>(null);
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState("");
  const today = todayLocal();

  const membersOf = (id: string) => interns.filter((i) => i.programme_id === id);
  const active = programmes.filter((p) => p.status === "active");
  const deleted = programmes.filter((p) => p.status === "deleted");

  async function save() {
    if (!form) return;
    setError("");
    setBusy("save");
    const { error } = await supabase.rpc("save_programme", {
      p_id: form.id,
      p_name: form.name.trim(),
      p_start: form.start || null,
      p_end: form.end || null,
    });
    setBusy("");
    if (error) return setError(error.message);
    const created = !form.id;
    setForm(null);
    await onChanged(created ? `Programme "${form.name.trim()}" created. Tick interns in the list and use Set programme to add them.` : "Programme saved.");
  }

  async function startDelete(p: Programme) {
    setError("");
    setTyped("");
    setReason("");
    setBusy(`count-${p.id}`);
    try {
      const days = await loadProgrammeDays(supabase, membersOf(p.id).map((i) => i.id));
      setDeleting({ p, days, exported: false });
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy("");
  }

  async function finalExport() {
    if (!deleting) return;
    const bytes = await buildProgrammeXlsx(deleting.p, membersOf(deleting.p.id), deleting.days, regionName);
    downloadBytes(bytes, `final-${slug(deleting.p.name)}-${today}.xlsx`, XLSX_TYPE);
    setDeleting({ ...deleting, exported: true });
  }

  async function confirmDelete() {
    if (!deleting) return;
    setError("");
    setBusy("delete");
    const { data, error } = await supabase.rpc("delete_programme_records", {
      p_programme_id: deleting.p.id,
      p_confirm_name: typed,
      p_reason: reason.trim(),
    });
    if (error) {
      setBusy("");
      return setError(error.message);
    }
    const r = data as { interns: number; days: number; signatures: number; paths: string[] };
    // signature files go in batches; the records are already gone
    let removed = 0;
    for (let i = 0; i < r.paths.length; i += 100) {
      const chunk = r.paths.slice(i, i + 100);
      try {
        const { error: e } = await supabase.storage.from("signatures").remove(chunk);
        if (!e) removed += chunk.length;
      } catch {
        // keep going: the report below says how many files are left
      }
    }
    setBusy("");
    const name = deleting.p.name;
    setDeleting(null);
    await onChanged(
      `Programme "${name}" deleted: ${r.interns} interns, ${r.days} days and ${removed} of ${r.paths.length} signature files removed.` +
        (removed < r.paths.length ? " Some files could not be removed; try again later from the Supabase dashboard." : ""),
    );
  }

  const summary = deleting && {
    interns: membersOf(deleting.p.id).length,
    days: deleting.days.length,
    signatures: deleting.days.filter((d) => d.signature_path).length,
  };

  return (
    <div className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">Programmes</h2>
          <p className="text-sm text-slate-600">Each intake of interns. When a programme is completed, download its final export and delete it here.</p>
        </div>
        {isSuper && !form && (
          <button className="btn-secondary" onClick={() => setForm({ id: null, name: "", start: "", end: "" })}>New programme</button>
        )}
      </div>

      {form && (
        <div className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="label" htmlFor="pg-name">Name</label>
            <input id="pg-name" className="input" placeholder="e.g. Gauteng 2026" maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="pg-start">Start date</label>
            <input id="pg-start" type="date" className="input" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="pg-end">End date</label>
            <input id="pg-end" type="date" className="input" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} />
          </div>
          <div className="flex gap-2 sm:col-span-4">
            <button className="btn-primary" disabled={busy === "save"} onClick={save}>{busy === "save" ? "Saving..." : form.id ? "Save" : "Create programme"}</button>
            <button className="btn-secondary" onClick={() => setForm(null)}>Cancel</button>
          </div>
        </div>
      )}

      {error && <p className="alert-error">{error}</p>}

      <table className="table">
        <thead>
          <tr><th>Programme</th><th>Dates</th><th>Interns</th><th></th></tr>
        </thead>
        <tbody>
          {active.map((p) => {
            const n = membersOf(p.id).length;
            const late = endedLongAgo(p, n, today);
            return (
              <tr key={p.id} className={late ? "bg-amber-50" : ""}>
                <td>
                  <div className="font-medium">{p.name}</div>
                  {late && <div className="text-xs font-medium text-amber-800">Ended over 30 days ago and still has records. Download the final export and delete it.</div>}
                </td>
                <td className="whitespace-nowrap">{p.start_date ? formatDate(p.start_date) : "?"} to {p.end_date ? formatDate(p.end_date) : "?"}</td>
                <td className="tabular-nums">{n}</td>
                <td className="whitespace-nowrap text-right">
                  {isSuper && (
                    <>
                      <button className="text-sm text-blue-700 hover:underline" onClick={() => setForm({ id: p.id, name: p.name, start: p.start_date ?? "", end: p.end_date ?? "" })}>Edit</button>
                      <button className="ml-3 text-sm text-red-700 hover:underline" disabled={busy === `count-${p.id}`} onClick={() => startDelete(p)}>
                        {busy === `count-${p.id}` ? "Counting..." : "Delete programme"}
                      </button>
                    </>
                  )}
                </td>
              </tr>
            );
          })}
          {active.length === 0 && (
            <tr><td colSpan={4} className="text-slate-600">No programmes yet.{isSuper ? " Create one, then put interns in it." : ""}</td></tr>
          )}
        </tbody>
      </table>

      {deleting && summary && (
        <div className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm" role="dialog" aria-label="Delete programme">
          <p className="font-semibold text-red-900">Delete programme &quot;{deleting.p.name}&quot;</p>
          <ul className="list-disc pl-5 text-red-900">
            <li>{summary.interns} intern accounts</li>
            <li>{summary.days} days of attendance</li>
            <li>{summary.signatures} signatures</li>
          </ul>
          <p>Everything above is deleted for good and cannot be restored. The interns will no longer be able to log in. Only the counts stay in the audit log.</p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">Step 1:</span>
            <button className="btn-secondary" onClick={finalExport}>Download final export (Excel)</button>
            {deleting.exported && <span className="text-emerald-800">Downloaded. Keep it with the daily backups.</span>}
          </div>
          <div className={`space-y-2 ${deleting.exported ? "" : "pointer-events-none opacity-50"}`}>
            <p><span className="font-medium">Step 2:</span> type the programme name and a reason.</p>
            <input className="input" aria-label="Programme name" placeholder={deleting.p.name} value={typed} onChange={(e) => setTyped(e.target.value)} disabled={!deleting.exported} />
            <input className="input" aria-label="Reason" placeholder="Reason, e.g. Programme completed on 11 Dec 2026" value={reason} onChange={(e) => setReason(e.target.value)} disabled={!deleting.exported} />
            <div className="flex gap-2">
              <button
                className="btn-danger"
                disabled={!deleting.exported || busy === "delete" || typed.trim().toLowerCase() !== deleting.p.name.trim().toLowerCase() || reason.trim().length < 5}
                onClick={confirmDelete}
              >
                {busy === "delete" ? "Deleting..." : `Delete ${summary.interns} interns for good`}
              </button>
              <button className="btn-secondary" onClick={() => setDeleting(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {deleted.length > 0 && (
        <details className="text-sm text-slate-600">
          <summary className="cursor-pointer">Deleted programmes ({deleted.length})</summary>
          <ul className="mt-2 space-y-1">
            {deleted.map((p) => (
              <li key={p.id}>
                {p.name}: deleted {p.deleted_at ? formatDate(p.deleted_at.slice(0, 10)) : ""}
                {p.deleted_summary && ` (${p.deleted_summary.interns} interns, ${p.deleted_summary.days} days, ${p.deleted_summary.signatures} signatures)`}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
