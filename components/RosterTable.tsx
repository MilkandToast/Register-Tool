"use client";

import { Fragment, useState } from "react";
import { ConfirmDelete } from "@/components/ConfirmDelete";
import { CorrectionForm } from "@/components/CorrectionForm";
import { StatusPill } from "@/components/StatusPill";
import { formatTime } from "@/lib/format";
import type { RosterRow } from "@/lib/staff-data";
import { createClient } from "@/lib/supabase/client";

const LOCATION_LABEL: Record<string, string> = {
  unavailable: "no location (PC?)",
  low_accuracy: "location inaccurate",
  not_configured: "office not set",
};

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
  const [correcting, setCorrecting] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  async function deleteEntry(row: RosterRow, reason: string): Promise<string | null> {
    if (!row.entry) return null;
    const { error } = await createClient().rpc("admin_delete_entry", { p_entry_id: row.entry.id, p_reason: reason });
    if (error) return error.message;
    setDeleting(null);
    onChanged(`${row.firstName} ${row.surname}'s record was removed from this register. You can restore it from Deleted items.`);
    return null;
  }
  const [signatureUrl, setSignatureUrl] = useState<{ id: string; url: string } | null>(null);

  async function showSignature(row: RosterRow) {
    if (!row.entry?.signature_path) return;
    const { data } = await createClient().storage.from("signatures").createSignedUrl(row.entry.signature_path, 60);
    if (data) setSignatureUrl({ id: row.studentId, url: data.signedUrl });
  }

  async function unlock(row: RosterRow) {
    const { error } = await createClient().rpc("reset_code_attempts", { p_session_id: sessionId, p_student_id: row.studentId });
    if (!error) onChanged();
  }

  if (rows.length === 0) {
    return <p className="p-4 text-sm text-slate-600">No active students are assigned to this class yet.</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Surname</th>
            <th>Employee no.</th>
            <th>Signed at</th>
            <th>Status</th>
            <th className="hidden md:table-cell">Distance</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <Fragment key={r.studentId}>
              <tr className={r.entry?.status === "signed" ? "bg-emerald-50/40" : ""}>
                <td>{r.firstName}</td>
                <td>{r.surname}</td>
                <td className="tabular-nums">{r.employeeNumber}</td>
                <td className="tabular-nums">{formatTime(r.entry?.signed_at)}</td>
                <td><StatusPill status={r.entry?.status ?? "none"} late={r.entry?.is_late} /></td>
                <td className="hidden text-xs text-slate-500 md:table-cell">
                  {r.distance != null
                    ? `${Math.round(r.distance)} m (±${Math.round(r.accuracy ?? 0)} m)${r.locationResult === "outside" ? " · outside" : ""}`
                    : r.entry?.status === "signed" && r.locationResult
                      ? LOCATION_LABEL[r.locationResult] ?? ""
                      : ""}
                </td>
                <td className="whitespace-nowrap text-right">
                  {!r.entry && r.codeFailures >= 10 && (
                    <span className="mr-3 text-sm text-red-700">
                      Locked (wrong codes)
                      {canCorrect && (
                        <button className="ml-2 text-brand-600 hover:underline" onClick={() => unlock(r)}>Unlock</button>
                      )}
                    </span>
                  )}
                  {r.entry?.signature_path && (
                    <button className="mr-3 text-sm text-brand-600 hover:underline" onClick={() => showSignature(r)}>Signature</button>
                  )}
                  {canCorrect && (
                    <button className="text-sm text-brand-600 hover:underline" onClick={() => setCorrecting(correcting === r.studentId ? null : r.studentId)}>Correct</button>
                  )}
                  {canDelete && r.entry && (
                    <button className="ml-3 text-sm text-red-700 hover:underline" onClick={() => setDeleting(deleting === r.studentId ? null : r.studentId)}>Delete</button>
                  )}
                </td>
              </tr>
              {signatureUrl?.id === r.studentId && (
                <tr>
                  <td colSpan={7}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={signatureUrl.url} alt={`Signature of ${r.firstName} ${r.surname}`} className="h-20 rounded border bg-white" />
                    <button className="mt-1 text-xs text-slate-500 hover:underline" onClick={() => setSignatureUrl(null)}>Hide</button>
                  </td>
                </tr>
              )}
              {deleting === r.studentId && (
                <tr>
                  <td colSpan={7}>
                    <ConfirmDelete
                      key={`open-${r.studentId}`}
                      buttonLabel=""
                      startOpen
                      onCancel={() => setDeleting(null)}
                      warning={<p>Remove {r.firstName} {r.surname}&apos;s record from this register? Use this for a record captured by mistake. To change attendance instead, use Correct.</p>}
                      onConfirm={(reason) => deleteEntry(r, reason)}
                    />
                  </td>
                </tr>
              )}
              {correcting === r.studentId && (
                <tr>
                  <td colSpan={7}>
                    <CorrectionForm
                      sessionId={sessionId}
                      studentId={r.studentId}
                      studentName={`${r.firstName} ${r.surname}`}
                      hasSignature={!!r.entry?.signature_path}
                      onCancel={() => setCorrecting(null)}
                      onDone={() => {
                        setCorrecting(null);
                        onChanged();
                      }}
                    />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
