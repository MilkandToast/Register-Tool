"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackupReminder } from "@/components/admin/BackupReminder";
import { ConfirmDelete } from "@/components/ConfirmDelete";
import { DeletedItems } from "@/components/DeletedItems";
import { RosterTable } from "@/components/RosterTable";
import type { ExportSession, InternExportSection } from "@/lib/exports";
import { formatDate, formatTime, todayLocal } from "@/lib/format";
import { loadInternRegister } from "@/lib/intern-data";
import { loadRoster, type RosterRow } from "@/lib/staff-data";
import { createClient } from "@/lib/supabase/client";
import type { ClassRow, Region, Session } from "@/lib/types";
import { toast } from "sonner";

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(d);
}

type SessionWithCounts = Session & { signed: number; total: number };

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// "all", "class:<id>" or "region:<id>"
type BackupGroup = string;

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function HistoryBrowser({
  classes,
  manageable,
  isSuper = false,
  regions = [],
}: {
  classes: ClassRow[];
  manageable: string[];
  isSuper?: boolean;
  regions?: Region[];
}) {
  const supabase = useMemo(() => createClient(), []);
  const [classId, setClassId] = useState<string>("all");
  const [backupLogged, setBackupLogged] = useState(0);
  const [from, setFrom] = useState(daysAgo(30));
  const [to, setTo] = useState(todayLocal());
  const [sessions, setSessions] = useState<SessionWithCounts[]>([]);
  const [selected, setSelected] = useState<Session | null>(null);
  const [rows, setRows] = useState<RosterRow[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [showDeleted, setShowDeleted] = useState(false);
  const [day, setDay] = useState(todayLocal());
  const [group, setGroup] = useState<BackupGroup>("all");

  const detailRef = useRef<HTMLDivElement>(null);
  const classById = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);

  const loadSessions = useCallback(async () => {
    setError("");
    let q = supabase
      .from("attendance_sessions")
      .select("*, attendance_entries(status)")
      .gte("session_date", from)
      .lte("session_date", to)
      .order("session_date", { ascending: false })
      .order("opened_at", { ascending: false });
    if (classId !== "all") q = q.eq("class_id", classId);
    const { data, error } = await q;
    if (error) return setError(error.message);
    setSessions(
      (data ?? []).map((s) => {
        const entries = (s.attendance_entries ?? []) as { status: string }[];
        return { ...(s as Session), signed: entries.filter((e) => e.status === "signed").length, total: entries.length };
      }),
    );
  }, [supabase, classId, from, to]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const openSession = useCallback(
    async (s: Session) => {
      setSelected(s);
      setRows([]);
      // on phones the details sit under the list, so bring them into view
      if (window.matchMedia("(max-width: 1023px)").matches) {
        requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
      }
      try {
        setRows(await loadRoster(supabase, s));
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [supabase],
  );

  // staff names for "opened by"
  async function staffNames(ids: string[]): Promise<Record<string, string>> {
    const missing = ids.filter((id) => id && !names[id]);
    if (missing.length === 0) return names;
    const { data } = await supabase.from("profiles").select("id, first_name, surname, email").in("id", missing);
    const next = { ...names };
    for (const p of data ?? []) next[p.id] = `${p.first_name} ${p.surname}`.trim() || p.email;
    setNames(next);
    return next;
  }

  // Signature images are only fetched for the PDF; Excel just says whether one was captured.
  async function toExport(list: Session[], withSignatures: boolean): Promise<ExportSession[]> {
    const who = await staffNames(list.flatMap((s) => [s.opened_by, s.closed_by ?? ""]));
    const out: ExportSession[] = [];
    for (const s of list) {
      const roster = selected?.id === s.id && rows.length ? rows : await loadRoster(supabase, s);
      const withSigs = await Promise.all(
        roster.map(async (r) => {
          let signature: Uint8Array | null = null;
          if (withSignatures && r.entry?.signature_path && r.entry.status === "signed") {
            const { data } = await supabase.storage.from("signatures").download(r.entry.signature_path);
            if (data) signature = new Uint8Array(await data.arrayBuffer());
          }
          return {
            firstName: r.firstName,
            surname: r.surname,
            employeeNumber: r.employeeNumber,
            status: r.entry?.status ?? "none",
            signedAt: r.entry?.signed_at ?? null,
            isLate: r.entry?.is_late ?? null,
            signature,
          };
        }),
      );
      out.push({
        className: classById.get(s.class_id)?.name ?? "",
        sessionDate: s.session_date,
        label: s.label,
        openedAt: s.opened_at,
        closedAt: s.closed_at,
        openedBy: who[s.opened_by] ?? "",
        closedBy: s.closed_by ? who[s.closed_by] ?? "" : null,
        rows: withSigs,
      });
    }
    return out;
  }

  // Builds and downloads one file. busyKey marks the button that started it.
  async function exportFile(kind: "pdf" | "xlsx", list: Session[], name: string, busyKey: string = kind, interns: InternExportSection[] = []): Promise<boolean> {
    setBusy(busyKey);
    setError("");
    let ok = false;
    try {
      const data = await toExport(list, kind === "pdf");
      // the PDF and Excel code is large, so it loads only when someone downloads
      const { buildRegisterPdf, buildRegisterXlsx, downloadBytes } = await import("@/lib/exports");
      if (kind === "pdf") downloadBytes(await buildRegisterPdf(data, interns), `${name}.pdf`, "application/pdf");
      else downloadBytes(await buildRegisterXlsx(data, interns), `${name}.xlsx`, XLSX_TYPE);
      ok = true;
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy("");
    return ok;
  }

  function exportPdf(list: Session[]) {
    const one = list.length === 1 ? list[0] : null;
    return exportFile("pdf", list, one ? `register-${classById.get(one.class_id)?.code}-${one.session_date}` : `registers-${from}-to-${to}`);
  }

  function exportXlsx(list: Session[]) {
    const one = list.length === 1 ? list[0] : null;
    return exportFile("xlsx", list, one ? `register-${classById.get(one.class_id)?.code}-${one.session_date}` : `attendance-${from}-to-${to}`);
  }

  // Daily backup for one day: every register this person can see and the
  // intern register (super admin and manager only), or just one group.
  async function exportDay(kind: "pdf" | "xlsx") {
    setBusy(`day-${kind}`);
    setError("");
    const [type, id] = group.split(":");
    const cls = type === "class" ? classById.get(id) : undefined;
    const region = type === "region" ? regions.find((r) => r.id === id) : undefined;
    const label = cls?.name ?? (region ? `${region.name} interns` : "");
    try {
      const [{ data, error }, interns] = await Promise.all([
        region
          ? Promise.resolve({ data: [] as Session[], error: null })
          : cls
            ? supabase.from("attendance_sessions").select("*").eq("session_date", day).eq("class_id", cls.id).order("opened_at")
            : supabase.from("attendance_sessions").select("*").eq("session_date", day).order("opened_at"),
        cls ? Promise.resolve([] as InternExportSection[]) : loadInternRegister(supabase, day, kind === "pdf", region?.id),
      ]);
      if (error) throw new Error(error.message);
      if (!data?.length && !interns.length) {
        setBusy("");
        return setError(label ? `There is no ${label} register on ${formatDate(day)}.` : `There are no registers on ${formatDate(day)}.`);
      }
      const name = label ? `register-${slug(region ? region.name : cls!.name)}-${day}` : `registers-${day}`;
      if (!(await exportFile(kind, (data ?? []) as Session[], name, `day-${kind}`, interns))) return;
      // logged so Admin can remind the super admin about a missed backup
      await supabase.rpc("record_backup_download", { p_day: day, p_group: group, p_kind: kind });
      setBackupLogged((n) => n + 1);
    } catch (e) {
      setBusy("");
      setError((e as Error).message);
    }
  }

  async function deleteRegister(s: Session, reason: string): Promise<string | null> {
    const { error } = await supabase.rpc("admin_delete_session", { p_session_id: s.id, p_reason: reason });
    if (error) return error.message;
    setSelected(null);
    setRows([]);
    toast.success(`The ${classById.get(s.class_id)?.name ?? ""} register for ${formatDate(s.session_date)} was deleted. You can restore it from Deleted items.`);
    await loadSessions();
    return null;
  }


  return (
    <div className="space-y-4">
      {isSuper && <BackupReminder refreshKey={backupLogged} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Attendance history</h1>
        {isSuper && (
          <button className="btn-secondary" onClick={() => setShowDeleted((v) => !v)}>
            {showDeleted ? "Hide deleted items" : "Deleted items"}
          </button>
        )}
      </div>

      {isSuper && showDeleted && (
        <DeletedItems
          classes={classes}
          onRestored={() => {
            loadSessions();
            if (selected) openSession(selected);
          }}
        />
      )}

      <div className="card flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1">
          <p className="font-semibold">Daily backup</p>
          <p className="text-xs text-slate-500">Registers of one day with signatures: all groups, one class or one intern region. Download them at the end of each day and keep the files safe.</p>
        </div>
        <div>
          <label className="label" htmlFor="backup-group">Group</label>
          <select id="backup-group" className="input" value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="all">All groups</option>
            {classes.length > 0 && (
              <optgroup label="Classes">
                {classes.map((c) => <option key={c.id} value={`class:${c.id}`}>{c.name}</option>)}
              </optgroup>
            )}
            {regions.length > 0 && (
              <optgroup label="Interns by region">
                {regions.map((r) => <option key={r.id} value={`region:${r.id}`}>{r.name}</option>)}
              </optgroup>
            )}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="backup-day">Day</label>
          <input id="backup-day" type="date" className="input" value={day} max={todayLocal()} onChange={(e) => setDay(e.target.value)} />
        </div>
        <div className="flex gap-2">
          <button className="btn-primary" disabled={!day || !!busy} onClick={() => exportDay("pdf")}>{busy === "day-pdf" ? "Building..." : "PDF with signatures"}</button>
          <button className="btn-secondary" disabled={!day || !!busy} onClick={() => exportDay("xlsx")}>{busy === "day-xlsx" ? "Building..." : "Excel"}</button>
        </div>
      </div>

      <div className="card grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="col-span-2 md:col-span-1">
          <label className="label" htmlFor="cls">Class</label>
          <select id="cls" className="input" value={classId} onChange={(e) => setClassId(e.target.value)}>
            {classes.length > 1 && <option value="all">All my classes</option>}
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="from">From</label>
          <input id="from" type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="to">To</label>
          <input id="to" type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="col-span-2 flex items-end gap-2 md:col-span-1">
          <button className="btn-secondary flex-1" disabled={!sessions.length || !!busy} onClick={() => exportPdf(sessions)}>{busy === "pdf" ? "..." : "All PDF"}</button>
          <button className="btn-secondary flex-1" disabled={!sessions.length || !!busy} onClick={() => exportXlsx(sessions)}>{busy === "xlsx" ? "..." : "All Excel"}</button>
        </div>
      </div>

      {error && <p className="alert-error">{error}</p>}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[22rem_1fr]">
        <div className="card max-h-[50vh] self-start overflow-y-auto p-0 lg:max-h-[70vh]">
          {sessions.length === 0 ? (
            <p className="p-4 text-sm text-slate-600">No registers in this period.</p>
          ) : (
            <ul>
              {sessions.map((s) => (
                <li key={s.id}>
                  <button
                    onClick={() => openSession(s)}
                    aria-current={selected?.id === s.id ? "true" : undefined}
                    className={`flex min-h-14 w-full items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 text-left hover:bg-slate-50 ${selected?.id === s.id ? "bg-brand-50" : ""}`}
                  >
                    <span>
                      <span className="block text-sm font-medium">{formatDate(s.session_date)}{s.label ? ` · ${s.label}` : ""}</span>
                      <span className="block text-xs text-slate-500">{classById.get(s.class_id)?.name} · {s.status === "open" ? "open now" : `closed ${formatTime(s.closed_at).slice(0, 5)}`}</span>
                    </span>
                    {s.status === "open" ? (
                      <span className="pill bg-emerald-100 text-emerald-800">Open · {s.signed}</span>
                    ) : (
                      <span className="text-sm tabular-nums text-slate-600">{s.signed}/{s.total} signed</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card scroll-mt-20 p-0" ref={detailRef}>
          {!selected ? (
            <p className="p-4 text-sm text-slate-600">Choose a register on the left to see who signed and to download it.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
                <div>
                  <p className="font-semibold">{classById.get(selected.class_id)?.name} · {formatDate(selected.session_date)}{selected.label ? ` · ${selected.label}` : ""}</p>
                  <p className="text-xs text-slate-500">Opened {formatTime(selected.opened_at)}{selected.closed_at ? ` · closed ${formatTime(selected.closed_at)}` : " · still open"}</p>
                </div>
                <div className="flex gap-2">
                  <button className="btn-primary" disabled={!!busy} onClick={() => exportPdf([selected])}>{busy === "pdf" ? "Building..." : "PDF"}</button>
                  <button className="btn-secondary" disabled={!!busy} onClick={() => exportXlsx([selected])}>{busy === "xlsx" ? "Building..." : "Excel"}</button>
                  {isSuper && (
                    <ConfirmDelete
                      key={selected.id}
                      buttonLabel="Delete register"
                      title="Delete this register?"
                      warning={
                        <p>
                          Delete this whole register and its {rows.length} {rows.length === 1 ? "record" : "records"}? It disappears from history, exports and
                          students&apos; own records{selected.status === "open" ? ", and it is closed now without marking anyone absent" : ""}. You can restore it later from Deleted items.
                        </p>
                      }
                      onConfirm={(reason) => deleteRegister(selected, reason)}
                    />
                  )}
                </div>
              </div>
              <RosterTable
                rows={rows}
                sessionId={selected.id}
                canCorrect={manageable.includes(selected.class_id)}
                canDelete={isSuper && selected.status === "closed"}
                onChanged={(msg) => {
                  if (msg) toast.success(msg);
                  openSession(selected);
                  loadSessions();
                }}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
