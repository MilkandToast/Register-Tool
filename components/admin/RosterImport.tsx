"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  parseRosterSheets,
  planRosterImport,
  toImportRows,
  type ExistingRoster,
  type InternAccount,
  type ParsedRoster,
  type RosterPlan,
  type SheetData,
} from "@/lib/roster";
import type { Region } from "@/lib/types";

interface ImportResult {
  added: number;
  updated: number;
  unchanged: number;
  approved: number;
  deactivated: number;
}

// Read every tab of the workbook in the browser. Only the parser decides
// which columns are used; nothing is sent until "Import" is pressed, and
// then only name, surname, MAN number, email, region and status.
async function readWorkbook(file: File): Promise<SheetData[]> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  return wb.worksheets.map((ws) => {
    const rows: unknown[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      rows[n - 1] = (row.values as unknown[]).slice(1);
    });
    return { name: ws.name, rows: Array.from(rows, (r) => r ?? []) };
  });
}

function List({ title, items, tone = "slate" }: { title: string; items: string[]; tone?: "slate" | "amber" | "red" | "emerald" }) {
  if (!items.length) return null;
  const colors = { slate: "text-slate-700", amber: "text-amber-800", red: "text-red-800", emerald: "text-emerald-800" };
  return (
    <details className="rounded-md border border-slate-200 bg-white p-2 text-sm">
      <summary className={`cursor-pointer font-medium ${colors[tone]}`}>{title} ({items.length})</summary>
      <ul className="mt-2 max-h-56 list-disc space-y-0.5 overflow-y-auto pl-5 text-slate-700">
        {items.map((t, i) => <li key={i}>{t}</li>)}
      </ul>
    </details>
  );
}

// Admin > Interns > Import roster (super admin only)
export function RosterImport({ regions, onDone }: { regions: Region[]; onDone: (msg: string) => Promise<void> }) {
  const [busy, setBusy] = useState<"" | "reading" | "importing">("");
  const [error, setError] = useState("");
  const [fileName, setFileName] = useState("");
  const [parsed, setParsed] = useState<ParsedRoster | null>(null);
  const [plan, setPlan] = useState<RosterPlan | null>(null);
  const [reason, setReason] = useState("");

  async function choose(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    setPlan(null);
    setParsed(null);
    setFileName(file.name);
    setBusy("reading");
    try {
      const sheets = await readWorkbook(file);
      const result = parseRosterSheets(sheets);
      if (!result.rows.length) throw new Error("No interns were found. Use the intake sheet, with Name, Surname, MAN No and Outlook Email columns.");
      const supabase = createClient();
      const regionName = (id: string | null) => regions.find((r) => r.id === id)?.name ?? null;
      const [roster, accounts] = await Promise.all([
        supabase.from("intern_roster").select("email, other_email, employee_number, first_name, surname, region_id, status"),
        supabase.from("profiles").select("id, email, employee_number, first_name, surname, status, region_id").eq("participant_type", "intern"),
      ]);
      if (roster.error || accounts.error) throw new Error((roster.error ?? accounts.error)!.message);
      const existing: ExistingRoster[] = (roster.data ?? []).map((r) => ({ ...r, region: regionName(r.region_id) }) as ExistingRoster);
      const interns: InternAccount[] = (accounts.data ?? []).map((a) => ({ ...a, region: regionName(a.region_id) }) as InternAccount);
      setParsed(result);
      setPlan(planRosterImport(result.rows, existing, interns));
    } catch (err) {
      setError((err as Error).message || "The file could not be read. Save it as .xlsx and try again.");
    }
    setBusy("");
  }

  async function runImport() {
    if (!parsed) return;
    setBusy("importing");
    setError("");
    const { data, error } = await createClient().rpc("import_intern_roster", {
      p_rows: toImportRows(parsed.rows),
      p_reason: reason.trim() || `Roster import (${fileName})`,
    });
    setBusy("");
    if (error) return setError(error.message);
    const r = data as ImportResult;
    setParsed(null);
    setPlan(null);
    setFileName("");
    await onDone(
      `Roster imported: ${r.added} added, ${r.updated} updated, ${r.unchanged} unchanged. ` +
        `${r.approved} waiting ${r.approved === 1 ? "intern" : "interns"} approved, ${r.deactivated} resigned ${r.deactivated === 1 ? "account" : "accounts"} deactivated.`,
    );
  }

  const row = (r: { firstName: string; surname: string; employeeNumber: string | null; region: string | null; email: string | null; status: string }) =>
    `${r.firstName} ${r.surname} · ${r.employeeNumber ?? "no MAN no."} · ${r.region ?? "no region"} · ${r.email ?? "no email"}${r.status === "resigned" ? " · resigned" : ""}`;
  const acc = (a: InternAccount) => `${a.first_name} ${a.surname} · ${a.employee_number ?? "no MAN no."} · ${a.email}`;

  return (
    <div className="card space-y-4">
      <div>
        <h3 className="text-lg font-semibold">Import the intern roster</h3>
        <p className="text-sm text-slate-600">
          Choose the intake sheet (.xlsx). Only name, surname, MAN number, Outlook email and region are read; ID numbers,
          phone numbers and gender are ignored and never leave this computer. NQF4 and NQF5 (classroom learners) are skipped.
          Nothing is saved until you press Import.
        </p>
      </div>
      <label className="flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-4 text-center hover:border-brand-600 hover:bg-brand-50 has-focus-visible:ring-2 has-focus-visible:ring-brand-600">
        <span className="font-semibold text-brand-700">
          {busy === "reading" ? "Reading..." : fileName && plan ? "Choose another file" : "Choose the intake sheet"}
        </span>
        <span className="text-sm text-slate-500">Excel file (.xlsx)</span>
        <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={choose} disabled={!!busy} />
      </label>
      {error && <p className="alert-error">{error}</p>}

      {plan && parsed && (
        <div className="space-y-2">
          <p className="text-sm">
            <strong>{fileName}</strong>: {parsed.rows.length} people read.
          </p>
          <div className="grid grid-cols-2 gap-2 text-center text-sm sm:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white p-3"><div className="text-xl font-semibold">{plan.added.length}</div>new on the roster</div>
            <div className="rounded-lg border border-slate-200 bg-white p-3"><div className="text-xl font-semibold">{plan.changed.length}</div>changed</div>
            <div className="rounded-lg border border-slate-200 bg-white p-3"><div className="text-xl font-semibold text-emerald-700">{plan.approve.length}</div>waiting, will be approved</div>
            <div className="rounded-lg border border-slate-200 bg-white p-3"><div className="text-xl font-semibold text-red-700">{plan.deactivate.length}</div>resigned, will be deactivated</div>
          </div>
          <List title="New on the roster" items={plan.added.map(row)} />
          <List title="Changed (name, MAN number, region or resigned)" items={plan.changed.map(row)} />
          <List title="Waiting interns who will be approved" items={plan.approve.map(acc)} tone="emerald" />
          <List title="Accounts that will be deactivated (resigned)" items={plan.deactivate.map(acc)} tone="red" />
          <List
            title="On the sheet, but signed up with a different MAN number (not approved, check them)"
            items={plan.mismatched.map((m) => `${acc(m.account)} · sheet says ${m.rosterNumber ?? "no MAN no."}`)}
            tone="amber"
          />
          <List title="Waiting interns who are not on the sheet (approve them yourself if they are real)" items={plan.notOnSheet.map(acc)} tone="amber" />
          <List title="Rows skipped" items={parsed.skipped.map((s) => `${s.tab}: ${s.name} · ${s.reason}`)} tone="amber" />
          <List title="Tabs skipped" items={parsed.skippedTabs} />
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-56 flex-1">
              <label className="label" htmlFor="roster-reason">Note for the audit log (optional)</label>
              <input id="roster-reason" className="input" placeholder={`Roster import (${fileName})`} value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            <button className="btn-primary" disabled={!!busy} onClick={runImport}>
              {busy === "importing" ? "Importing..." : `Import ${parsed.rows.length} people`}
            </button>
            <button className="btn-secondary" disabled={!!busy} onClick={() => { setPlan(null); setParsed(null); setFileName(""); }}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
