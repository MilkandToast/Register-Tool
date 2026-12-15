"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { StudentBulkBar } from "@/components/admin/StudentBulkBar";
import type { StudentRow } from "@/components/admin/StudentPanels";
import { FilterChips, Pager, SortHeader, STATUS_LABEL, STATUS_PILL, useSortedPage } from "@/components/admin/table-kit";
import { LoadingBlock } from "@/components/Loading";
import { ROW_MENU_BUTTON } from "@/components/row-menu-style";
import { todayLocal } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type { AccountStatus, ClassRow, Profile } from "@/lib/types";

// The menu and the side panel load after the list, so the page opens fast.
const RowMenu = dynamic(() => import("@/components/RowMenu"), {
  ssr: false,
  loading: () => <span className={ROW_MENU_BUTTON} aria-hidden="true">···</span>,
});
const StudentPanel = dynamic(() => import("@/components/admin/StudentPanels"), { ssr: false });

type StatusFilter = "all" | AccountStatus;
type SortKey = "name" | "employee" | "class" | "status";

export function StudentsAdmin({ classes, isSuper }: { classes: ClassRow[]; isSuper: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [students, setStudents] = useState<StudentRow[] | null>(null);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [classFilter, setClassFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [panel, setPanel] = useState<{ id: string; panel: "edit" | "history" } | null>(null);
  const [error, setError] = useState("");
  const [failures, setFailures] = useState<string[]>([]);

  const load = useCallback(async () => {
    // Only students: interns have their own page, and staff are left out below.
    const [profiles, roles, memberships] = await Promise.all([
      supabase.from("profiles").select("*").neq("participant_type", "intern"),
      supabase.from("user_roles").select("user_id, role"),
      supabase.from("class_memberships").select("student_id, class_id").is("valid_to", null),
    ]);
    const err = profiles.error || roles.error || memberships.error;
    if (err) return setError(err.message);
    const staff = new Set((roles.data ?? []).filter((r) => r.role !== "student").map((r) => r.user_id as string));
    const isStudent = new Set((roles.data ?? []).filter((r) => r.role === "student").map((r) => r.user_id as string));
    const classOf = new Map((memberships.data ?? []).map((m) => [m.student_id as string, m.class_id as string]));
    setStudents(
      (profiles.data as Profile[])
        .filter((p) => isStudent.has(p.id) && !staff.has(p.id))
        .map((p) => ({ ...p, classId: classOf.get(p.id) ?? null })),
    );
  }, [supabase]);

  useEffect(() => {
    load();
  }, [load]);

  const all = useMemo(() => students ?? [], [students]);
  const className = useCallback((id: string | null) => classes.find((c) => c.id === id)?.name ?? "", [classes]);
  const term = search.trim().toLowerCase();
  const inClass = (p: StudentRow) => classFilter === "all" || (classFilter === "none" ? !p.classId : p.classId === classFilter);
  const matchesTerm = (p: StudentRow) => !term || `${p.first_name} ${p.surname} ${p.employee_number ?? ""} ${p.email}`.toLowerCase().includes(term);
  const list = useMemo(
    () => all.filter((p) => (status === "all" || p.status === status) && inClass(p) && matchesTerm(p)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, status, classFilter, term],
  );
  const view = useSortedPage<StudentRow, SortKey>(
    list,
    (p, key) =>
      key === "name" ? `${p.surname} ${p.first_name}` : key === "employee" ? p.employee_number ?? "" : key === "class" ? className(p.classId) : STATUS_LABEL[p.status],
    "name",
  );
  const { resetPage } = view;
  useEffect(() => {
    resetPage();
    // back to page 1 whenever the filters change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, classFilter, term]);

  const countBy = (s: StatusFilter) => all.filter((p) => inClass(p) && (s === "all" || p.status === s)).length;
  const pendingCount = all.filter((p) => p.status === "pending").length;
  const selectedVisible = list.filter((p) => selected.has(p.id));
  const pageAllSelected = view.rows.length > 0 && view.rows.every((p) => selected.has(p.id));
  const name = (p: StudentRow) => `${p.first_name} ${p.surname}`.trim() || p.email;
  const open = panel ? all.find((p) => p.id === panel.id) : undefined;

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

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

  async function approve(p: StudentRow) {
    setError("");
    const { error } = await supabase.rpc("set_account_status", { p_user_id: p.id, p_status: "active", p_reason: "Approved" });
    if (error) setError(error.message);
    else toast.success(`${p.first_name} approved.`);
    await load();
  }

  async function exportList() {
    // the Excel code is large, so it loads only when someone downloads
    const { buildStudentListXlsx, downloadBytes } = await import("@/lib/exports");
    const bytes = await buildStudentListXlsx(
      list.map((p) => ({
            firstName: p.first_name,
            surname: p.surname,
            employeeNumber: p.employee_number,
            email: p.email,
            cellphone: p.cellphone,
            className: className(p.classId),
            status: STATUS_LABEL[p.status],
            joined: p.created_at.slice(0, 10),
          })),
    );
    const cls = classFilter === "all" ? "all" : classFilter === "none" ? "no-class" : classes.find((c) => c.id === classFilter)?.code ?? "class";
    downloadBytes(bytes, `students-${cls}-${todayLocal()}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Students</h2>
        <button className="btn-secondary" disabled={list.length === 0} onClick={exportList} title="Download the students listed below as an Excel file">
          Excel ({list.length})
        </button>
      </div>

      <div className="card space-y-3">
        <div className="flex flex-wrap gap-3">
          <input
            className="input min-w-56 flex-1"
            type="search"
            aria-label="Search students"
            placeholder="Search name, employee number or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select className="input w-auto" aria-label="Class" value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
            <option value="all">All classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name} ({all.filter((p) => p.classId === c.id).length})</option>
            ))}
            <option value="none">No class yet ({all.filter((p) => !p.classId).length})</option>
          </select>
        </div>
        <FilterChips<StatusFilter>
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

      {pendingCount > 0 && status !== "pending" && (
        <button className="alert-info w-full text-left" onClick={() => setStatus("pending")}>
          {pendingCount} new {pendingCount === 1 ? "student is" : "students are"} waiting for approval. Show them.
        </button>
      )}
      {error && <p className="alert-error" role="alert">{error}</p>}
      {failures.length > 0 && (
        <div className="alert-error">
          <ul className="list-disc pl-5">{failures.map((f) => <li key={f}>{f}</li>)}</ul>
          <button className="mt-1 text-xs hover:underline" onClick={() => setFailures([])}>Dismiss</button>
        </div>
      )}
      {isSuper && selectedVisible.length > 0 && (
        <StudentBulkBar
          selected={selectedVisible.map((p) => ({ id: p.id, status: p.status, classId: p.classId, name: name(p) }))}
          classes={classes}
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
        {!students ? (
          <div className="p-4"><LoadingBlock rows={5} /></div>
        ) : list.length === 0 ? (
          <p className="p-4 text-sm text-slate-600">{all.length === 0 ? "No students have signed up yet." : "Nobody matches."}</p>
        ) : (
          <>
            {/* phones: one card per student */}
            <ul className="divide-y divide-slate-100 md:hidden">
              {view.rows.map((p) => (
                <li key={p.id} className={`flex items-center gap-2 py-2 pr-1 pl-3 ${selected.has(p.id) ? "bg-brand-50" : ""}`}>
                  {isSuper && (
                    <input type="checkbox" className="size-5 shrink-0 accent-brand-600" aria-label={`Select ${name(p)}`} checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{name(p)}</p>
                    <p className="truncate text-sm text-slate-500">{[p.employee_number, className(p.classId) || "No class"].filter(Boolean).join(" · ")}</p>
                  </div>
                  {isSuper && p.status === "pending" && p.classId ? (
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
                    <SortHeader label="Employee no." sortKey="employee" sort={view.sort} onSort={view.onSort} />
                    <th className="hidden lg:table-cell">Cellphone</th>
                    <SortHeader label="Class" sortKey="class" sort={view.sort} onSort={view.onSort} />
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
                      <td className="tabular-nums">{p.employee_number}</td>
                      <td className="hidden tabular-nums lg:table-cell">{p.cellphone}</td>
                      <td>{className(p.classId) || <span className="text-slate-400">No class</span>}</td>
                      <td><span className={`pill ${STATUS_PILL[p.status]}`}>{STATUS_LABEL[p.status]}</span></td>
                      <td className="py-1 text-right whitespace-nowrap">
                        {isSuper && p.status === "pending" && (
                          <button
                            className="btn-primary mr-1 min-h-9 px-3"
                            disabled={!p.classId}
                            title={p.classId ? "" : "Give them a class first (Edit)"}
                            onClick={() => approve(p)}
                          >
                            Approve
                          </button>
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
        <StudentPanel
          key={open.id + panel.panel}
          person={open}
          panel={panel.panel}
          classes={classes}
          isSuper={isSuper}
          onClose={() => setPanel(null)}
          onChanged={async (text) => {
            setPanel(null);
            toast.success(text);
            await load();
          }}
        />
      )}
    </div>
  );

  function actionsFor(p: StudentRow) {
    const actions = [{ label: "Attendance history", onSelect: () => setPanel({ id: p.id, panel: "history" }) }];
    if (isSuper) actions.unshift({ label: p.status === "pending" && !p.classId ? "Edit and give a class" : "Edit", onSelect: () => setPanel({ id: p.id, panel: "edit" }) });
    return actions;
  }
}
