"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { ConfirmDelete } from "@/components/ConfirmDelete";
import { CorrectionForm } from "@/components/CorrectionForm";
import type { RowAction } from "@/components/RowMenu";
import { ROW_MENU_BUTTON } from "@/components/row-menu-style";
import { StatusPill } from "@/components/StatusPill";
import { formatTime } from "@/lib/format";
import type { RosterRow } from "@/lib/staff-data";
import { createClient } from "@/lib/supabase/client";

// The menu and pop-ups load after the page, so the register itself stays light.
const RowMenu = dynamic(() => import("./RowMenu"), {
  ssr: false,
  loading: () => (
    <span className={ROW_MENU_BUTTON} aria-hidden="true">···</span>
  ),
});
const RowDialog = dynamic(() => import("./RowDialog"), { ssr: false });

const LOCATION_LABEL: Record<string, string> = {
  unavailable: "no location (PC?)",
  low_accuracy: "location inaccurate",
  not_configured: "office not set",
};

type Filter = "all" | "waiting" | "signed" | "late" | "absent" | "excused";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "waiting", label: "Not signed" },
  { key: "signed", label: "Signed" },
  { key: "late", label: "Late" },
  { key: "absent", label: "Absent" },
  { key: "excused", label: "Excused" },
];

function matches(r: RosterRow, f: Filter): boolean {
  const s = r.entry?.status;
  switch (f) {
    case "all":
      return true;
    case "waiting":
      return !r.entry;
    case "signed":
      return s === "signed";
    case "late":
      return s === "signed" && !!r.entry?.is_late;
    default:
      return s === f;
  }
}

function locationNote(r: RosterRow): string {
  if (r.distance != null) {
    return `${Math.round(r.distance)} m (±${Math.round(r.accuracy ?? 0)} m)${r.locationResult === "outside" ? " · outside" : ""}`;
  }
  return r.entry?.status === "signed" && r.locationResult ? LOCATION_LABEL[r.locationResult] ?? "" : "";
}

export function RosterTable({
  rows,
  sessionId,
  canCorrect,
  canDelete = false,
  onChanged,
}: {
  rows: RosterRow[];
  sessionId: string;
  canCorrect: boolean;
  canDelete?: boolean;
  onChanged: (message?: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [correcting, setCorrecting] = useState<RosterRow | null>(null);
  const [deleting, setDeleting] = useState<RosterRow | null>(null);
  const [signature, setSignature] = useState<{ row: RosterRow; url: string } | null>(null);

  async function deleteEntry(row: RosterRow, reason: string): Promise<string | null> {
    if (!row.entry) return null;
    const { error } = await createClient().rpc("admin_delete_entry", { p_entry_id: row.entry.id, p_reason: reason });
    if (error) return error.message;
    setDeleting(null);
    onChanged(`${row.firstName} ${row.surname}'s record was removed from this register. You can restore it from Deleted items.`);
    return null;
  }

  async function showSignature(row: RosterRow) {
    if (!row.entry?.signature_path) return;
    const { data } = await createClient().storage.from("signatures").createSignedUrl(row.entry.signature_path, 60);
    if (data) setSignature({ row, url: data.signedUrl });
  }

  async function unlock(row: RosterRow) {
    const { error } = await createClient().rpc("reset_code_attempts", { p_session_id: sessionId, p_student_id: row.studentId });
    if (!error) onChanged(`${row.firstName} can try the code again.`);
  }

  function actionsFor(r: RosterRow): RowAction[] {
    const list: RowAction[] = [];
    if (r.entry?.signature_path) list.push({ label: "View signature", onSelect: () => showSignature(r) });
    if (canCorrect && !r.entry && r.codeFailures >= 10) list.push({ label: "Unlock code", onSelect: () => unlock(r) });
    if (canCorrect) list.push({ label: "Correct", onSelect: () => setCorrecting(r) });
    if (canDelete && r.entry) list.push({ label: "Delete record", onSelect: () => setDeleting(r), danger: true });
    return list;
  }

  if (rows.length === 0) {
    return <p className="p-4 text-sm text-slate-600">No active students are assigned to this class yet.</p>;
  }

  const counts = Object.fromEntries(FILTERS.map((f) => [f.key, rows.filter((r) => matches(r, f.key)).length])) as Record<Filter, number>;
  const term = search.trim().toLowerCase();
  const visible = rows.filter(
    (r) => matches(r, filter) && (!term || `${r.firstName} ${r.surname} ${r.employeeNumber ?? ""}`.toLowerCase().includes(term)),
  );
  const name = (r: RosterRow) => `${r.firstName} ${r.surname}`;
  const menu = (r: RosterRow) => {
    const actions = actionsFor(r);
    return actions.length ? <RowMenu label={`Actions for ${name(r)}`} actions={actions} /> : null;
  };
  const locked = (r: RosterRow) => !r.entry && r.codeFailures >= 10;

  return (
    <div>
      <div className="space-y-3 border-b border-slate-100 p-3 sm:p-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
          {FILTERS.filter((f) => f.key === "all" || f.key === "waiting" || f.key === "signed" || counts[f.key] > 0).map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium ${
                filter === f.key ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {f.label}
              <span className="tabular-nums text-slate-500">{counts[f.key]}</span>
            </button>
          ))}
        </div>
        {rows.length > 8 && (
          <input
            className="input"
            type="search"
            aria-label="Search this register"
            placeholder="Search name, surname or employee number"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}
      </div>

      {visible.length === 0 ? (
        <p className="p-4 text-sm text-slate-600">{filter === "waiting" && !term ? "Everyone has signed." : "Nobody matches."}</p>
      ) : (
        <>
          {/* phones: one card per person */}
          <ul className="divide-y divide-slate-100 md:hidden">
            {visible.map((r) => (
              <li key={r.studentId} className="flex items-center gap-2 py-2 pr-1 pl-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{name(r)}</p>
                  <p className="truncate text-sm text-slate-500">
                    {[r.employeeNumber, r.entry?.signed_at ? formatTime(r.entry.signed_at).slice(0, 5) : ""].filter(Boolean).join(" · ")}
                    {locked(r) && <span className="text-red-700"> · locked (wrong codes)</span>}
                  </p>
                </div>
                <StatusPill status={r.entry?.status ?? "none"} late={r.entry?.is_late} />
                {menu(r)}
              </li>
            ))}
          </ul>

          {/* computers: a table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Surname</th>
                  <th>Employee no.</th>
                  <th>Signed at</th>
                  <th>Status</th>
                  <th>Location</th>
                  <th><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.studentId}>
                    <td>{r.firstName}</td>
                    <td>{r.surname}</td>
                    <td className="tabular-nums">{r.employeeNumber}</td>
                    <td className="tabular-nums">{formatTime(r.entry?.signed_at)}</td>
                    <td>
                      <StatusPill status={r.entry?.status ?? "none"} late={r.entry?.is_late} />
                      {locked(r) && <span className="ml-2 text-xs text-red-700">Locked (wrong codes)</span>}
                    </td>
                    <td className="text-xs text-slate-500">{locationNote(r)}</td>
                    <td className="w-12 py-1 text-right">{menu(r)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {correcting && (
        <RowDialog title={`Correct ${name(correcting)}`} description="Change this person's attendance for this register." onClose={() => setCorrecting(null)}>
          <CorrectionForm
            sessionId={sessionId}
            studentId={correcting.studentId}
            hasSignature={!!correcting.entry?.signature_path}
            onCancel={() => setCorrecting(null)}
            onDone={() => {
              const who = name(correcting);
              setCorrecting(null);
              onChanged(`${who}'s attendance was corrected.`);
            }}
          />
        </RowDialog>
      )}

      {signature && (
        <RowDialog
          title={`Signature of ${name(signature.row)}`}
          description={signature.row.entry?.signed_at ? `Signed at ${formatTime(signature.row.entry.signed_at)}` : undefined}
          onClose={() => setSignature(null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={signature.url} alt={`Signature of ${name(signature.row)}`} className="h-40 w-full rounded-lg border border-slate-200 bg-white object-contain" />
        </RowDialog>
      )}

      {deleting && (
        <ConfirmDelete
          key={deleting.studentId}
          buttonLabel=""
          startOpen
          title="Remove this record?"
          onCancel={() => setDeleting(null)}
          warning={<p>Remove {name(deleting)}&apos;s record from this register? Use this for a record captured by mistake. To change attendance instead, use Correct.</p>}
          onConfirm={(reason) => deleteEntry(deleting, reason)}
        />
      )}
    </div>
  );
}
