"use client";

import { useCallback, useEffect, useState } from "react";
import { ClassCode } from "@/components/ClassCode";
import { RosterTable } from "@/components/RosterTable";
import { formatDate, formatTime, todayLocal } from "@/lib/format";
import { loadRoster, type RosterRow } from "@/lib/staff-data";
import { createClient } from "@/lib/supabase/client";
import type { ClassRow, Session } from "@/lib/types";

function nowHHMM(): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Johannesburg",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());
}

export function StaffDashboard({ classes, manageable }: { classes: ClassRow[]; manageable: string[] }) {
  const [classId, setClassId] = useState(classes[0]?.id ?? "");
  const [session, setSession] = useState<Session | null>(null);
  const [rows, setRows] = useState<RosterRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [label, setLabel] = useState("");
  const [startTime, setStartTime] = useState(nowHHMM());
  const [grace, setGrace] = useState(15);
  const [confirmClose, setConfirmClose] = useState(false);
  const [busy, setBusy] = useState(false);

  const canManage = manageable.includes(classId);
  const cls = classes.find((c) => c.id === classId);

  const refresh = useCallback(async () => {
    if (!classId) return;
    const supabase = createClient();
    setError("");
    const { data, error } = await supabase
      .from("attendance_sessions")
      .select("*")
      .eq("class_id", classId)
      .eq("status", "open")
      .maybeSingle();
    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }
    const s = (data as Session | null) ?? null;
    setSession(s);
    try {
      setRows(s ? await loadRoster(supabase, s) : []);
    } catch (e) {
      setError((e as Error).message);
    }
    setLoading(false);
  }, [classId]);

  useEffect(() => {
    setLoading(true);
    refresh();
  }, [refresh]);

  // Live updates: new signatures and register open/close for this class.
  useEffect(() => {
    if (!classId) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`staff-${classId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "attendance_entries", filter: `class_id=eq.${classId}` }, () => refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "attendance_sessions", filter: `class_id=eq.${classId}` }, () => refresh())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [classId, refresh]);

  async function openRegister(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    // South Africa is UTC+2 all year (no daylight saving).
    const startsAt = startTime ? `${todayLocal()}T${startTime}:00+02:00` : null;
    const { error } = await createClient().rpc("open_session", {
      p_class_id: classId,
      p_label: label.trim() || null,
      p_starts_at: startsAt,
      p_grace_minutes: grace,
    });
    setBusy(false);
    if (error) return setError(error.message);
    setLabel("");
    refresh();
  }

  async function closeRegister() {
    if (!session) return;
    setBusy(true);
    const { error } = await createClient().rpc("close_session", { p_session_id: session.id });
    setBusy(false);
    setConfirmClose(false);
    if (error) return setError(error.message);
    refresh();
  }

  const signed = rows.filter((r) => r.entry?.status === "signed").length;
  const late = rows.filter((r) => r.entry?.status === "signed" && r.entry.is_late).length;

  if (classes.length === 0) {
    return <p className="alert-info">You have not been given access to a class yet. Ask the super administrator.</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Live register</h1>
          <p className="text-sm text-slate-600">{formatDate(todayLocal())}</p>
        </div>
        {classes.length > 1 && (
          <div className="flex gap-1 rounded-lg bg-slate-200 p-1">
            {classes.map((c) => (
              <button
                key={c.id}
                onClick={() => setClassId(c.id)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium ${c.id === classId ? "bg-white shadow-sm" : "text-slate-600"}`}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && <p className="alert-error">{error}</p>}

      {loading ? (
        <p className="text-sm text-slate-600">Loading...</p>
      ) : session ? (
        <>
          <div className="card flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">Register open</p>
              <p className="text-lg font-semibold">{cls?.name}{session.label ? ` · ${session.label}` : ""}</p>
              <p className="text-sm text-slate-600">
                Opened {formatTime(session.opened_at)}
                {session.starts_at ? ` · starts ${formatTime(session.starts_at).slice(0, 5)}, ${session.grace_minutes} min grace` : ""}
              </p>
            </div>
            <div className="flex items-center gap-6">
              <div className="text-center">
                <p className="text-3xl font-semibold tabular-nums">{signed}<span className="text-lg text-slate-400">/{rows.length}</span></p>
                <p className="text-xs text-slate-500">signed{late ? ` · ${late} late` : ""}</p>
              </div>
              {canManage &&
                (confirmClose ? (
                  <div className="flex gap-2">
                    <button className="btn-danger" onClick={closeRegister} disabled={busy}>Yes, close</button>
                    <button className="btn-secondary" onClick={() => setConfirmClose(false)}>Cancel</button>
                  </div>
                ) : (
                  <button className="btn-secondary" onClick={() => setConfirmClose(true)}>Close register</button>
                ))}
            </div>
          </div>
          {session.session_date === todayLocal() && <ClassCode sessionId={session.id} className={cls?.name ?? ""} />}
          {session.session_date < todayLocal() && (
            <p className="alert-error">
              This register was opened on {formatDate(session.session_date)} and was never closed. Students can no longer sign it.
              {canManage ? " Close it now to mark absences, then open today's register." : " The facilitator or super admin needs to close it."}
            </p>
          )}
          {confirmClose && (
            <p className="alert-info">Closing stops all signing. Students who have not signed will be marked absent.</p>
          )}
          <div className="card p-0">
            <RosterTable rows={rows} sessionId={session.id} canCorrect={canManage} onChanged={refresh} />
          </div>
        </>
      ) : canManage ? (
        <form onSubmit={openRegister} className="card space-y-4">
          <div>
            <p className="text-lg font-semibold">The {cls?.name} register is closed</p>
            <p className="text-sm text-slate-600">Open it so students can sign from their phones.</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="label">Session name (optional)</label>
              <input id="label" className="input" placeholder="e.g. Morning" value={label} onChange={(e) => setLabel(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="start">Class start time</label>
              <input id="start" type="time" className="input" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="grace">Late after (minutes)</label>
              <input id="grace" type="number" min={0} max={240} className="input" value={grace} onChange={(e) => setGrace(Number(e.target.value))} />
            </div>
          </div>
          <button className="btn-primary" disabled={busy}>{busy ? "Opening..." : "Open register"}</button>
        </form>
      ) : (
        <div className="card">
          <p className="text-lg font-semibold">The {cls?.name} register is closed</p>
          <p className="text-sm text-slate-600">It will appear here as soon as the facilitator opens it.</p>
        </div>
      )}
    </div>
  );
}
