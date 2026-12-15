"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { StudentBulkBar } from "@/components/admin/StudentBulkBar";
import { FilterChips, Pager, SortHeader, STATUS_LABEL, STATUS_PILL, useSortedPage } from "@/components/admin/table-kit";
import { LoadingBlock } from "@/components/Loading";
import { ROW_MENU_BUTTON } from "@/components/row-menu-style";
import { createClient } from "@/lib/supabase/client";
import type { AccountStatus, Profile, Programme, Region } from "@/lib/types";

type Intern = Profile;
type SortKey = "name" | "man" | "region" | "programme" | "status";

// The menu and the side panel load after the list.
const RowMenu = dynamic(() => import("@/components/RowMenu"), {
  ssr: false,
  loading: () => <span className={ROW_MENU_BUTTON} aria-hidden="true">···</span>,
});
// Programmes and roster import bring the Excel code, so they load only when opened.
const ProgrammesPanel = dynamic(() => import("@/components/admin/ProgrammesPanel").then((m) => m.ProgrammesPanel), {
  ssr: false,
  loading: () => <div className="card"><LoadingBlock rows={3} /></div>,
});
const RosterImport = dynamic(() => import("@/components/admin/RosterImport").then((m) => m.RosterImport), {
  ssr: false,
  loading: () => <div className="card"><LoadingBlock rows={3} /></div>,
});
const InternPanel = dynamic(() => import("@/components/admin/InternPanels"), { ssr: false });

// Admin > Interns: approve, edit and find interns by region. The manager
// sees the same list read-only.
export function InternsAdmin({ isSuper }: { isSuper: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [interns, setInterns] = useState<Intern[] | null>(null);
  const [regions, setRegions] = useState<Region[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"all" | AccountStatus>("all");
  const [region, setRegion] = useState("all");
  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [programme, setProgramme] = useState("all");
  const [showProgrammes, setShowProgrammes] = useState(false);
  const [bulkProgramme, setBulkProgramme] = useState("");
  const [panel, setPanel] = useState<{ id: string; panel: "edit" | "history" } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState("");
  const [failures, setFailures] = useState<string[]>([]);
  const [showImport, setShowImport] = useState(false);
  // emails on the roster (active), and how many people it lists
  const [roster, setRoster] = useState<{ emails: Set<string>; count: number }>({ emails: new Set(), count: 0 });

  const load = useCallback(async () => {
    const [p, r, ro, pg] = await Promise.all([
      supabase.from("profiles").select("*").eq("participant_type", "intern").order("surname"),
      supabase.from("regions").select("*").order("sort_order"),
      supabase.from("intern_roster").select("email, other_email, status"),
      supabase.from("programmes").select("*").order("created_at", { ascending: false }),
    ]);
    setProgrammes((pg.data ?? []) as Programme[]);
    if (p.error || r.error) return setError((p.error ?? r.error)!.message);
    setInterns(p.data as Intern[]);
    setRegions(r.data as Region[]);
    const active = ((ro.data ?? []) as { email: string | null; other_email: string | null; status: string }[]).filter((x) => x.status === "active");
    setRoster({ emails: new Set(active.flatMap((x) => [x.email, x.other_email]).filter((x): x is string => !!x)), count: active.length });
  }, [supabase]);

  useEffect(() => {
    load();
  }, [load]);

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string) {
    setError("");
    const { error } = await fn();
    if (error) setError(error.message);
    else toast.success(ok);
    await load();
  }

  const all = useMemo(() => interns ?? [], [interns]);
  const regionName = (id: string | null) => regions.find((r) => r.id === id)?.name ?? "";
  const term = search.trim().toLowerCase();
  const inScope = (p: Intern) =>
    (region === "all" || p.region_id === region) &&
    (programme === "all" || (programme === "none" ? !p.programme_id : p.programme_id === programme)) &&
    (!term ||
      `${p.first_name} ${p.surname} ${p.employee_number ?? ""} ${p.email} ${p.work_location ?? ""} ${p.department ?? ""} ${p.mentor_name ?? ""}`
        .toLowerCase()
        .includes(term));
  const list = useMemo(
    () => all.filter((p) => (status === "all" || p.status === status) && inScope(p)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, status, region, programme, term],
  );
  const countBy = (s: "all" | AccountStatus) => all.filter((p) => inScope(p) && (s === "all" || p.status === s)).length;
  const pendingCount = all.filter((p) => p.status === "pending").length;
  const regionCount = (id: string) => all.filter((p) => p.region_id === id).length;
  const activeProgrammes = programmes.filter((p) => p.status === "active");
  const programmeName = (id: string | null | undefined) => programmes.find((p) => p.id === id)?.name ?? "";
  const noProgramme = all.filter((p) => !p.programme_id).length;

  async function setProgrammeFor(ids: string[]) {
    const target = bulkProgramme === "none" ? null : bulkProgramme;
    setError("");
    const { data, error } = await supabase.rpc("set_intern_programme", { p_user_ids: ids, p_programme_id: target, p_reason: "Set programme (bulk)" });
    if (error) return setError(error.message);
    toast.success(target ? `${data ?? ids.length} interns put in ${programmeName(target)}.` : `${data ?? ids.length} interns taken out of their programme.`);
    setSelected(new Set());
    setBulkProgramme("");
    await load();
  }
  const view = useSortedPage<Intern, SortKey>(
    list,
    (p, key) =>
      key === "name"
        ? `${p.surname} ${p.first_name}`
        : key === "man"
          ? p.employee_number ?? ""
          : key === "region"
            ? regionName(p.region_id)
            : key === "programme"
              ? programmeName(p.programme_id)
              : STATUS_LABEL[p.status],
    "name",
  );
  const { resetPage } = view;
  useEffect(() => {
    resetPage();
    // back to page 1 whenever the filters change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, region, programme, term]);
  const selectedVisible = list.filter((p) => selected.has(p.id));
  const pageAllSelected = view.rows.length > 0 && view.rows.every((p) => selected.has(p.id));
  const name = (p: Intern) => `${p.first_name} ${p.surname}`.trim() || p.email;
  const open = panel ? all.find((p) => p.id === panel.id) : undefined;
  const notOnRoster = (p: Intern) => p.status === "pending" && roster.count > 0 && !roster.emails.has(p.email);

  function togglePage() {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const p of view.rows) {
        if (pageAllSelected) next.delete(p.id);
        else next.add(p.id);
      }
      return next;
    });
  }

  function actionsFor(p: Intern) {
    const actions = [{ label: "Details and history", onSelect: () => setPanel({ id: p.id, panel: "history" }) }];
    if (isSuper) actions.unshift({ label: "Edit", onSelect: () => setPanel({ id: p.id, panel: "edit" }) });
    return actions;
  }

  const approve = (p: Intern) =>
    run(() => supabase.rpc("set_account_status", { p_user_id: p.id, p_status: "active", p_reason: "Approved" }), `${p.first_name} approved.`);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Interns</h2>
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary" aria-expanded={showProgrammes} onClick={() => setShowProgrammes((v) => !v)}>
            {showProgrammes ? "Close programmes" : "Programmes"}
          </button>
          {isSuper && (
            <button className="btn-secondary" aria-expanded={showImport} onClick={() => setShowImport((v) => !v)} title={`${roster.count} interns on the roster`}>
              {showImport ? "Close import" : "Import roster"}
            </button>
          )}
        </div>
      </div>

      <div className="card space-y-3">
        <div className="flex flex-wrap gap-3">
          <input
            className="input min-w-56 flex-1"
            type="search"
            aria-label="Search interns"
            placeholder="Search name, MAN no., email, location, department or mentor"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select className="input w-auto" aria-label="Region" value={region} onChange={(e) => setRegion(e.target.value)}>
            <option value="all">All regions ({all.length})</option>
            {regions.map((r) => <option key={r.id} value={r.id}>{r.name} ({regionCount(r.id)})</option>)}
          </select>
          <select className="input w-auto" aria-label="Programme" value={programme} onChange={(e) => setProgramme(e.target.value)}>
            <option value="all">All programmes</option>
            <option value="none">No programme ({noProgramme})</option>
            {activeProgrammes.map((p) => <option key={p.id} value={p.id}>{p.name} ({all.filter((i) => i.programme_id === p.id).length})</option>)}
          </select>
        </div>
        <FilterChips<"all" | AccountStatus>
          label="Status"
          value={status}
          onChange={setStatus}
          options={[
            { key: "all", label: "All", count: countBy("all") },
            { key: "pending", label: "Waiting", count: countBy("pending") },
            { key: "active", label: "Active", count: countBy("active") },
            { key: "deactivated", label: "Deactivated", count: countBy("deactivated") },
          ]}
        />
      </div>

      {isSuper && showImport && (
        <RosterImport
          regions={regions}
          onDone={async (text) => {
            setShowImport(false);
            setError("");
            toast.success(text);
            await load();
          }}
        />
      )}

      {showProgrammes && (
        <ProgrammesPanel
          programmes={programmes}
          interns={all}
          regionName={regionName}
          isSuper={isSuper}
          onChanged={async (text) => {
            setError("");
            toast.success(text);
            await load();
          }}
        />
      )}

      {pendingCount > 0 && status !== "pending" && (
        <button className="alert-info w-full text-left" onClick={() => setStatus("pending")}>
          {pendingCount} new {pendingCount === 1 ? "intern is" : "interns are"} waiting for approval. Show them.
        </button>
      )}
      {error && <p className="alert-error">{error}</p>}
      {failures.length > 0 && (
        <div className="alert-error">
          <ul className="list-disc pl-5">{failures.map((f) => <li key={f}>{f}</li>)}</ul>
          <button className="mt-1 text-xs hover:underline" onClick={() => setFailures([])}>Dismiss</button>
        </div>
      )}
      {isSuper && selectedVisible.length > 0 && (
        <div className="card flex flex-wrap items-center gap-2 py-2 text-sm">
          <span>Set programme for {selectedVisible.length} ticked {selectedVisible.length === 1 ? "intern" : "interns"}:</span>
          <select className="input w-auto" aria-label="Programme for ticked interns" value={bulkProgramme} onChange={(e) => setBulkProgramme(e.target.value)}>
            <option value="">Choose a programme</option>
            {activeProgrammes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            <option value="none">No programme</option>
          </select>
          <button className="btn-secondary" disabled={!bulkProgramme} onClick={() => setProgrammeFor(selectedVisible.map((p) => p.id))}>Set programme</button>
          {activeProgrammes.length === 0 && <span className="text-slate-500">Create a programme first (Programmes button).</span>}
        </div>
      )}
      {isSuper && selectedVisible.length > 0 && (
        <StudentBulkBar
          interns
          classes={[]}
          selected={selectedVisible.map((p) => ({ id: p.id, status: p.status, classId: null, noClassNeeded: true, name: name(p) }))}
          onClear={() => setSelected(new Set())}
          onDone={async (text, failed) => {
            setError("");
            toast.success(text);
            setFailures(failed);
            setSelected(new Set());
            await load();
          }}
        />
      )}

      <div className="card p-0">
        {!interns ? (
          <div className="p-4"><LoadingBlock rows={5} /></div>
        ) : list.length === 0 ? (
          <p className="p-4 text-sm text-slate-600">{all.length === 0 ? "No interns have signed up yet." : "Nobody matches."}</p>
        ) : (
          <>
            {/* phones: one card per intern */}
            <ul className="divide-y divide-slate-100 md:hidden">
              {view.rows.map((p) => (
                <li key={p.id} className={`flex items-center gap-2 py-2 pr-1 pl-3 ${selected.has(p.id) ? "bg-brand-50" : ""}`}>
                  {isSuper && (
                    <input type="checkbox" className="size-5 shrink-0 accent-brand-600" aria-label={`Select ${name(p)}`} checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{name(p)}</p>
                    <p className="truncate text-sm text-slate-500">
                      {[p.employee_number, regionName(p.region_id)].filter(Boolean).join(" · ")}
                      {notOnRoster(p) && <span className="text-amber-700"> · not on roster</span>}
                    </p>
                  </div>
                  {isSuper && p.status === "pending" ? (
                    <button className="btn-primary min-h-9 px-3" onClick={() => approve(p)}>Approve</button>
                  ) : (
                    <span className={`pill ${STATUS_PILL[p.status]}`}>{STATUS_LABEL[p.status]}</span>
                  )}
                  <RowMenu label={`Actions for ${name(p)}`} actions={actionsFor(p)} />
                </li>
              ))}
            </ul>

            {/* computers: a sortable table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="table">
                <thead className="sticky top-0 z-10 bg-white">
                  <tr>
                    {isSuper && (
                      <th className="w-10">
                        <input type="checkbox" className="size-4 accent-brand-600" aria-label="Select everyone on this page" checked={pageAllSelected} onChange={togglePage} />
                      </th>
                    )}
                    <SortHeader label="Name" sortKey="name" sort={view.sort} onSort={view.onSort} />
                    <SortHeader label="MAN no." sortKey="man" sort={view.sort} onSort={view.onSort} />
                    <SortHeader label="Region" sortKey="region" sort={view.sort} onSort={view.onSort} />
                    <SortHeader label="Programme" sortKey="programme" sort={view.sort} onSort={view.onSort} className="hidden lg:table-cell" />
                    <th className="hidden xl:table-cell">Department</th>
                    <th className="hidden xl:table-cell">Manager or mentor</th>
                    <SortHeader label="Status" sortKey="status" sort={view.sort} onSort={view.onSort} />
                    <th><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {view.rows.map((p) => (
                    <tr key={p.id} className={selected.has(p.id) ? "bg-brand-50" : ""}>
                      {isSuper && (
                        <td>
                          <input type="checkbox" className="size-4 accent-brand-600" aria-label={`Select ${name(p)}`} checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                        </td>
                      )}
                      <td>
                        <div className="font-medium">{name(p)}</div>
                        <div className="text-xs text-slate-500">{p.email}</div>
                      </td>
                      <td className="font-mono tabular-nums">{p.employee_number}</td>
                      <td>{regionName(p.region_id)}</td>
                      <td className="hidden lg:table-cell">{programmeName(p.programme_id) || <span className="text-slate-400">None</span>}</td>
                      <td className="hidden xl:table-cell">{p.department}</td>
                      <td className="hidden xl:table-cell">{p.mentor_name}</td>
                      <td>
                        <span className={`pill ${STATUS_PILL[p.status]}`}>{STATUS_LABEL[p.status]}</span>
                        {notOnRoster(p) && <div className="mt-1 text-xs text-amber-700" title="Their email is not on the imported roster">Not on roster</div>}
                      </td>
                      <td className="py-1 text-right whitespace-nowrap">
                        {isSuper && p.status === "pending" && (
                          <button className="btn-primary mr-1 min-h-9 px-3" onClick={() => approve(p)}>Approve</button>
                        )}
                        <RowMenu label={`Actions for ${name(p)}`} actions={actionsFor(p)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={view.page} pages={view.pages} total={view.total} onPage={view.setPage} />
          </>
        )}
      </div>

      {open && panel && (
        <InternPanel
          key={open.id + panel.panel}
          intern={open}
          panel={panel.panel}
          regions={regions}
          isSuper={isSuper}
          programmeName={programmeName(open.programme_id)}
          onClose={() => setPanel(null)}
          onChanged={async (text) => {
            setPanel(null);
            toast.success(text);
            await load();
          }}
          onStatus={async (s, reason) => {
            setPanel(null);
            await run(() => supabase.rpc("set_account_status", { p_user_id: open.id, p_status: s, p_reason: reason }), `${open.first_name} is now ${s}.`);
          }}
        />
      )}
    </div>
  );
}

