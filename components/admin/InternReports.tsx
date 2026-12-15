"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { InternExportSection } from "@/lib/exports";
import { isWeekend } from "@/lib/intern";
import { loadInternRegister } from "@/lib/intern-data";
import { formatDate, todayLocal } from "@/lib/format";
import {
  ABSENCE_FLAG,
  buildInternReportXlsx,
  buildReport,
  dayHeading,
  filterInterns,
  monthOf,
  weekOf,
  type Mark,
  type Period,
  type ReportIntern,
  type ReportRow,
} from "@/lib/intern-report";
import { createClient } from "@/lib/supabase/client";
import type { Profile, Region } from "@/lib/types";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import { FilterChips } from "@/components/admin/table-kit";
import { LoadingBlock } from "@/components/Loading";

const RowDialog = dynamic(() => import("@/components/RowDialog"), { ssr: false });

type View = "today" | "week" | "month";
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const saDate = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date(iso));

function MarkPill({ mark, today, admin }: { mark: Mark; today?: boolean; admin?: boolean }) {
  if (mark === "present" && admin) return <span className="pill bg-sky-100 text-sky-800" title="Marked present by an administrator">Present (admin)</span>;
  if (mark === "present") return <span className="pill bg-emerald-100 text-emerald-800">Present</span>;
  if (mark === "absent") return today ? <span className="pill bg-amber-100 text-amber-800">Not signed yet</span> : <span className="pill bg-red-100 text-red-800">Absent</span>;
  return <span className="text-slate-300">–</span>;
}

// Admin > Intern reports: who signed today, a week or a month, by region,
// location, department or mentor, with Excel exports. Super admin and
// manager only (the database only shows interns to them).
interface Editing {
  intern: ReportIntern;
  day: string;
  undo: boolean;
}

export function InternReports({ isSuper = false }: { isSuper?: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [view, setView] = useState<View>("today");
  const [day, setDay] = useState(todayLocal());
  const [region, setRegion] = useState("all");
  const [text, setText] = useState("");
  const [interns, setInterns] = useState<ReportIntern[] | null>(null);
  const [regions, setRegions] = useState<Region[]>([]);
  const [signed, setSigned] = useState<Map<string, Set<string>>>(new Map());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [pdfProgress, setPdfProgress] = useState("");
  // days an administrator marked present ("internId|day")
  const [adminMarked, setAdminMarked] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Editing | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const today = todayLocal();

  const period: Period = useMemo(
    () => (view === "today" ? { from: day, to: day, days: [day] } : view === "week" ? weekOf(day) : monthOf(day)),
    [view, day],
  );

  // the intern list changes rarely: load it once
  useEffect(() => {
    Promise.all([
      supabase
        .from("profiles")
        .select("id, first_name, surname, employee_number, region_id, work_location, department, mentor_name, created_at, status")
        .eq("participant_type", "intern")
        .in("status", ["active", "deactivated"]),
      supabase.from("regions").select("*").order("sort_order"),
    ]).then(([p, r]) => {
      if (p.error || r.error) return setError((p.error ?? r.error)!.message);
      const regs = r.data as Region[];
      const byId = new Map(regs.map((x) => [x.id, x]));
      setRegions(regs);
      setInterns(
        (p.data as Profile[]).map((x) => ({
          id: x.id,
          firstName: x.first_name,
          surname: x.surname,
          employeeNumber: x.employee_number,
          region: (x.region_id && byId.get(x.region_id)?.name) || "No region",
          regionOrder: (x.region_id && byId.get(x.region_id)?.sort_order) || 999,
          workLocation: x.work_location ?? "",
          department: x.department ?? "",
          mentorName: x.mentor_name ?? "",
          joined: saDate(x.created_at),
          active: x.status === "active",
        })),
      );
    });
  }, [supabase]);

  // only the signed days in the period are fetched
  const loadDays = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.from("intern_days").select("intern_id, day, source").gte("day", period.from).lte("day", period.to);
    setLoading(false);
    if (error) return setError(error.message);
    const m = new Map<string, Set<string>>();
    const marked = new Set<string>();
    for (const r of (data ?? []) as { intern_id: string; day: string; source?: string }[]) {
      if (!m.has(r.intern_id)) m.set(r.intern_id, new Set());
      m.get(r.intern_id)!.add(r.day);
      if (r.source === "admin") marked.add(`${r.intern_id}|${r.day}`);
    }
    setSigned(m);
    setAdminMarked(marked);
  }, [supabase, period.from, period.to]);

  useEffect(() => {
    loadDays();
  }, [loadDays]);

  const rows = useMemo(
    () => buildReport(filterInterns(interns ?? [], { region, text }), signed, period.days, today, view === "month" ? ABSENCE_FLAG : Infinity),
    [interns, region, text, signed, period.days, today, view],
  );
  const presentCount = rows.filter((r) => r.present > 0).length;
  const flagged = rows.filter((r) => r.flagged).length;
  const shownDays = view === "week" ? period.days : [];

  function startEdit(intern: ReportIntern, d: string, undo: boolean) {
    setEditing({ intern, day: d, undo });
    setReason("");
    setError("");
  }

  // super admin: mark a missed day present (or undo one they marked)
  async function saveEdit() {
    if (!editing) return;
    if (reason.trim().length < 3) return setError("Please give a reason.");
    setSaving(true);
    const { error } = await supabase.rpc(editing.undo ? "admin_unmark_intern_present" : "admin_mark_intern_present", {
      p_intern_id: editing.intern.id,
      p_day: editing.day,
      p_reason: reason.trim(),
    });
    setSaving(false);
    if (error) return setError(error.message);
    const who = `${editing.intern.firstName} ${editing.intern.surname}`;
    toast.success(editing.undo ? `${who} is no longer marked present on ${formatDate(editing.day)}.` : `${who} is marked present on ${formatDate(editing.day)}.`);
    setEditing(null);
    await loadDays();
  }

  function dayCell(r: ReportRow, k: number) {
    const d = period.days[k];
    const m = r.marks[k];
    const admin = adminMarked.has(`${r.intern.id}|${d}`);
    return (
      <div className="flex flex-col items-start gap-0.5 whitespace-nowrap">
        <MarkPill mark={m} today={d === today} admin={admin} />
        {isSuper && m === "absent" && (
          <button className="text-xs font-medium text-brand-600 hover:underline" onClick={() => startEdit(r.intern, d, false)}>Mark present</button>
        )}
        {isSuper && admin && (
          <button className="text-xs text-slate-500 hover:underline" onClick={() => startEdit(r.intern, d, true)}>Undo</button>
        )}
      </div>
    );
  }

  // shared by the Excel and PDF downloads
  function exportInfo() {
    const where = region === "all" ? "all regions" : region;
    const label = view === "today" ? formatDate(day) : view === "week" ? `week of ${formatDate(period.from)}` : new Intl.DateTimeFormat("en-ZA", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${period.from}T00:00:00Z`));
    return {
      title: `Intern attendance, ${label}, ${where}${text.trim() ? ` (filter: ${text.trim()})` : ""}`,
      name: `interns-${view === "today" ? "day" : view}-${view === "month" ? period.from.slice(0, 7) : period.from}-${slug(region === "all" ? "all-regions" : region)}`,
    };
  }

  async function exportExcel() {
    const { title, name } = exportInfo();
    const [bytes, { downloadBytes }] = await Promise.all([
      buildInternReportXlsx({ title, days: period.days, rows, monthly: view === "month", today }),
      import("@/lib/exports"),
    ]);
    downloadBytes(bytes, `${name}.xlsx`, XLSX_TYPE);
  }

  // Same register as System Support and Technical Support: one section per
  // region per day with name, surname, email, Present/Absent and signature.
  // Week and month give one register for every weekday up to today.
  async function exportPdf() {
    const { name } = exportInfo();
    const days = view === "today" ? [day] : period.days.filter((d) => !isWeekend(d) && d <= today);
    const regionId = region === "all" ? undefined : regions.find((r) => r.name === region)?.id;
    const shown = new Set(rows.map((r) => r.intern.id));
    setError("");
    try {
      const sections: InternExportSection[] = [];
      for (const [k, d] of days.entries()) {
        setPdfProgress(days.length > 1 ? `Building PDF: day ${k + 1} of ${days.length}...` : "Building PDF...");
        for (const s of await loadInternRegister(supabase, d, true, regionId)) {
          const kept = s.rows.filter((r) => !r.internId || shown.has(r.internId));
          if (kept.length) sections.push({ ...s, rows: kept });
        }
      }
      if (!sections.length) return setError("There is nothing to put in the PDF for this period.");
      // the PDF code is large, so it loads only when someone downloads
      const { buildRegisterPdf, downloadBytes } = await import("@/lib/exports");
      const bytes = await buildRegisterPdf([], sections);
      downloadBytes(bytes, `${name}.pdf`, "application/pdf");
    } catch (e) {
      setError(`The PDF could not be made: ${(e as Error).message}`);
    } finally {
      setPdfProgress("");
    }
  }

  const totalDays = rows.reduce((n, r) => n + r.present + r.absent, 0);
  const presentDays = rows.reduce((n, r) => n + r.present, 0);
  const absentToday = rows.filter((r) => r.marks[0] === "absent").length;
  const tiles =
    view === "today"
      ? [
          { label: "Interns", value: rows.length, tone: "text-slate-900" },
          { label: "Present", value: presentCount, tone: "text-emerald-700" },
          { label: day === today ? "Not signed yet" : "Absent", value: absentToday, tone: absentToday ? "text-red-700" : "text-slate-900" },
        ]
      : [
          { label: "Interns", value: rows.length, tone: "text-slate-900" },
          { label: "Days present", value: totalDays ? `${Math.round((presentDays / totalDays) * 100)}%` : "–", tone: "text-emerald-700" },
          view === "month"
            ? { label: `${ABSENCE_FLAG}+ absences`, value: flagged, tone: flagged ? "text-red-700" : "text-slate-900" }
            : { label: "Absent days", value: totalDays - presentDays, tone: totalDays - presentDays ? "text-red-700" : "text-slate-900" },
        ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Intern reports</h2>
        <div className="flex gap-2">
          <button className="btn-secondary" disabled={!rows.length || !!pdfProgress} onClick={exportPdf}>{pdfProgress ? "Building..." : "PDF"}</button>
          <button className="btn-secondary" disabled={!rows.length} onClick={exportExcel}>Excel</button>
        </div>
      </div>

      <div className="card space-y-3">
        <FilterChips<View>
          label="Period"
          value={view}
          onChange={setView}
          options={[
            { key: "today", label: "Day" },
            { key: "week", label: "Week" },
            { key: "month", label: "Month" },
          ]}
        />
        <div className="grid gap-3 sm:grid-cols-[auto_auto_1fr]">
          <div>
            <label className="label" htmlFor="rep-day">{view === "today" ? "Day" : view === "week" ? "Any day in the week" : "Any day in the month"}</label>
            <input id="rep-day" type="date" className="input" value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="rep-region">Region</label>
            <select id="rep-region" className="input" value={region} onChange={(e) => setRegion(e.target.value)}>
              <option value="all">All regions (national)</option>
              {regions.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="rep-text">Location, department or mentor</label>
            <input id="rep-text" type="search" className="input" placeholder="e.g. East London, Field Support, Jane Doe" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {tiles.map((t) => (
          <div key={t.label} className="card py-3">
            <p className={`text-2xl font-semibold tabular-nums ${t.tone}`}>{interns ? t.value : "…"}</p>
            <p className="text-sm text-slate-600">{t.label}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
        <span>{view === "today" ? formatDate(day) : `${formatDate(period.from)} to ${formatDate(period.to)}`}</span>
        {view === "month" && flagged > 0 && <span>· interns with {ABSENCE_FLAG}+ absences are listed first</span>}
        {loading && <span>· Loading...</span>}
        {pdfProgress && <span role="status">· {pdfProgress}</span>}
      </div>

      {editing && (
        <RowDialog
          title={`${editing.undo ? "Undo present" : "Mark present"}: ${editing.intern.firstName} ${editing.intern.surname}`}
          description={`${editing.intern.employeeNumber ?? ""} · ${formatDate(editing.day)}`}
          onClose={() => setEditing(null)}
        >
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              {editing.undo
                ? "The day goes back to Absent."
                : "Use this when the intern was at work but forgot to sign. The day shows as Present (admin) with no signature, and your reason is kept in the audit log."}
            </p>
            <div>
              <label className="label" htmlFor="mark-reason">Reason</label>
              <input id="mark-reason" className="input" autoFocus placeholder="e.g. At work, forgot to sign (confirmed by mentor)" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            {error && <p className="alert-error" role="alert">{error}</p>}
            <div className="flex justify-end gap-2">
              <button className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
              <button className="btn-primary" disabled={saving} onClick={saveEdit}>{saving ? "Saving..." : editing.undo ? "Undo" : "Mark present"}</button>
            </div>
          </div>
        </RowDialog>
      )}
      {error && !editing && <p className="alert-error" role="alert">{error}</p>}

      <div className="card overflow-x-auto p-0">
        <table className="table">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-white">Name</th><th>MAN no.</th><th>Region</th><th className="hidden lg:table-cell">Location</th><th className="hidden lg:table-cell">Department</th><th className="hidden xl:table-cell">Manager or mentor</th>
              {view === "today" && <th>Status</th>}
              {shownDays.map((d) => <th key={d} className="whitespace-nowrap">{dayHeading(d)}</th>)}
              {view !== "today" && <><th>Present</th><th>Absent</th></>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.intern.id} className={r.flagged ? "bg-red-50" : ""}>
                <td className={`sticky left-0 z-10 ${r.flagged ? "bg-red-50" : "bg-white"}`}>
                  <div className="font-medium">{r.intern.firstName} {r.intern.surname}</div>
                  {!r.intern.active && <div className="text-xs text-slate-500">Deactivated</div>}
                  {r.flagged && <div className="text-xs font-medium text-red-700">{r.absent} absences this month</div>}
                </td>
                <td className="tabular-nums">{r.intern.employeeNumber}</td>
                <td>{r.intern.region}</td>
                <td className="hidden lg:table-cell">{r.intern.workLocation}</td>
                <td className="hidden lg:table-cell">{r.intern.department}</td>
                <td className="hidden xl:table-cell">{r.intern.mentorName}</td>
                {view === "today" && <td>{dayCell(r, 0)}</td>}
                {view === "week" && r.marks.map((_, k) => <td key={k}>{dayCell(r, k)}</td>)}
                {view !== "today" && <><td className="tabular-nums">{r.present}</td><td className="tabular-nums">{r.absent}</td></>}
              </tr>
            ))}
            {interns && rows.length === 0 && (
              <tr><td colSpan={12} className="text-slate-600">No interns match.</td></tr>
            )}
            {!interns && !error && (
              <tr><td colSpan={12}><LoadingBlock rows={4} /></td></tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">
        A weekday without a signature counts as absent from the day the intern joined. Weekends only show when someone signed.
        Deactivated interns only appear for days they signed.
      </p>
    </div>
  );
}
