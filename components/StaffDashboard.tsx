"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { ClassCode } from "@/components/ClassCode";
import { RosterTable } from "@/components/RosterTable";
import { formatDate, formatTime, todayLocal } from "@/lib/format";
import { loadRoster, type RosterRow } from "@/lib/staff-data";
import { createClient } from "@/lib/supabase/client";
import type { ClassRow, Session } from "@/lib/types";
import { LoadingBlock } from "@/components/Loading";

const CloseRegisterDialog = dynamic(() => import("./CloseRegisterDialog"), { ssr: false });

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
  const [notice, setNotice] = useState("");

  // short "done" note after a correction; hides itself
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(t);
  }, [notice]);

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

  function changed(message?: string) {
    if (message) setNotice(message);
    refresh();
  }

  const signed = rows.filter((r) => r.entry?.status === "signed").length;
  const late = rows.filter((r) => r.entry?.status === "signed" && r.entry.is_late).length;

  if (classes.length === 0) {
    return <p className="alert-info">You have not been given access to a class yet. Ask the super administrator.</p>;
  }

  const notSigned = rows.filter((r) => !r.entry).length;
  const pct = rows.length ? Math.round((signed / rows.length) * 100) : 0;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Live register</h1>
        <p className="text-sm text-slate-600">{formatDate(todayLocal())}</p>
      </div>

      {classes.length > 1 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Class">
          {classes.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={c.id === classId}
              onClick={() => setClassId(c.id)}
              className={`min-h-11 rounded-full border px-4 text-sm font-medium ${
                c.id === classId ? "border-primary bg-primary text-primary-foreground" : "border-slate-300 bg-card text-slate-700 hover:bg-slate-50"
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>
      )}

      {error && <p className="alert-error" role="alert">{error}</p>}
      {notice && <p className="alert-success" role="status">{notice}</p>}

      {loading ? (
        <LoadingBlock rows={4} />
      ) : session ? (
        <>
          <div className="card space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-emerald-700">Register open</p>
                <p className="text-lg font-semibold">{cls?.name}{session.label ? ` · ${session.label}` : ""}</p>
                <p className="text-sm text-slate-600">
                  Opened {formatTime(session.opened_at).slice(0, 5)}
                  {session.starts_at ? ` · starts ${formatTime(session.starts_at).slice(0, 5)}, late after ${session.grace_minutes} min` : ""}
                </p>
              </div>
              {canManage && (
                <button className="btn-secondary" onClick={() => setConfirmClose(true)}>Close register</button>
              )}
            </div>
            <div>
              <p className="flex items-baseline justify-between gap-2">
                <span className="text-2xl font-semibold tabular-nums">
                  {signed} <span className="text-base font-normal text-slate-500">of {rows.length} signed</span>
                </span>
                <span className="text-sm text-slate-600">
                  {late ? `${late} late · ` : ""}{notSigned} still to sign
                </span>
              </p>
              <div
                className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"
                role="progressbar"
                aria-label="Signed"
                aria-valuemin={0}
                aria-valuemax={rows.length}
                aria-valuenow={signed}
              >
                <div className="h-full rounded-full bg-emerald-600 transition-[width] duration-500" style={{ width: `${pct}%` }} />
              </div>
            </div>
            {confirmClose && (
              <CloseRegisterDialog
                className={cls?.name ?? ""}
                notSigned={notSigned}
                busy={busy}
                onConfirm={closeRegister}
                onCancel={() => setConfirmClose(false)}
              />
            )}
          </div>
          {session.session_date === todayLocal() && (
            <ClassCode sessionId={session.id} className={cls?.name ?? ""} progress={`${signed} of ${rows.length} signed`} />
          )}
          {session.session_date < todayLocal() && (
            <p className="alert-error">
              This register was opened on {formatDate(session.session_date)} and was never closed. Students can no longer sign it.
              {canManage ? " Close it now to mark absences, then open today's register." : " The facilitator or super admin needs to close it."}
            </p>
          )}
          <div className="card p-0">
            <RosterTable rows={rows} sessionId={session.id} canCorrect={canManage} onChanged={changed} />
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
          <button className="btn-primary w-full sm:w-auto" disabled={busy}>{busy ? "Opening..." : "Open register"}</button>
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
