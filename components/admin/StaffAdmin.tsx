"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ResetPassword } from "@/components/admin/ResetPassword";
import { STATUS_LABEL, STATUS_PILL } from "@/components/admin/table-kit";
import { LoadingBlock } from "@/components/Loading";
import { createClient } from "@/lib/supabase/client";
import type { AppRole, ClassRow, Profile } from "@/lib/types";

interface StaffPerson extends Profile {
  roles: AppRole[];
  facilitatorClasses: string[];
}

const ROLE_LABEL: Record<AppRole, string> = {
  super_admin: "Super admin",
  manager: "Manager",
  facilitator: "Facilitator",
  student: "Student",
};
const STAFF_ROLES: AppRole[] = ["super_admin", "manager", "facilitator", "student"];

// A toggle that looks like a chip: on = filled.
function Toggle({ on, disabled, label, onChange }: { on: boolean; disabled: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`inline-flex min-h-9 items-center rounded-full border px-3 text-sm font-medium disabled:cursor-default ${
        on ? "border-primary bg-primary text-primary-foreground" : "border-slate-300 bg-card text-slate-600"
      } ${disabled ? "opacity-70" : "hover:shadow-sm"}`}
    >
      {on ? "✓ " : ""}
      {label}
    </button>
  );
}

// Admin > Staff: who has which role and which classes each facilitator runs.
export function StaffAdmin({ classes, isSuper, selfId }: { classes: ClassRow[]; isSuper: boolean; selfId: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [people, setPeople] = useState<StaffPerson[] | null>(null);
  const [everyone, setEveryone] = useState<Profile[]>([]);
  const [error, setError] = useState("");
  const [addEmail, setAddEmail] = useState("");
  const [addRole, setAddRole] = useState<AppRole>("facilitator");
  const [confirmDeactivate, setConfirmDeactivate] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [profiles, roles, access] = await Promise.all([
      supabase.from("profiles").select("*").order("surname"),
      supabase.from("user_roles").select("user_id, role"),
      supabase.from("facilitator_class_access").select("facilitator_id, class_id"),
    ]);
    const err = profiles.error || roles.error || access.error;
    if (err) return setError(err.message);
    const all = profiles.data as Profile[];
    setEveryone(all);
    setPeople(
      all
        .map((p) => ({
          ...p,
          roles: (roles.data ?? []).filter((r) => r.user_id === p.id).map((r) => r.role as AppRole),
          facilitatorClasses: (access.data ?? []).filter((a) => a.facilitator_id === p.id).map((a) => a.class_id as string),
        }))
        .filter((p) => p.roles.some((r) => r !== "student")),
    );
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

  async function addStaff(e: React.FormEvent) {
    e.preventDefault();
    const p = everyone.find((x) => x.email.toLowerCase() === addEmail.trim().toLowerCase());
    if (!p) return setError("No account with that email. Ask them to create an account first, then add them here.");
    await run(
      () => supabase.rpc("set_role", { p_user_id: p.id, p_role: addRole, p_granted: true, p_reason: `Added as ${ROLE_LABEL[addRole]}` }),
      addRole === "facilitator"
        ? `${p.email} is now a facilitator. Give them a class below.`
        : `${p.email} is now a ${ROLE_LABEL[addRole].toLowerCase()}. They set up two-step sign-in the next time they log in.`,
    );
    setAddEmail("");
  }

  const nameOf = (p: StaffPerson) => `${p.first_name} ${p.surname}`.trim() || p.email;

  return (
    <div className="space-y-3">
      <h2 className="text-xl font-semibold">Staff</h2>

      {isSuper && (
        <form onSubmit={addStaff} className="card grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
          <div>
            <label className="label" htmlFor="add">Add staff by account email</label>
            <input id="add" type="email" className="input" placeholder="They need an account first" value={addEmail} onChange={(e) => setAddEmail(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="add-role">As</label>
            <select id="add-role" className="input" value={addRole} onChange={(e) => setAddRole(e.target.value as AppRole)}>
              <option value="facilitator">Facilitator</option>
              <option value="manager">Manager (read only)</option>
              <option value="super_admin">Super admin</option>
            </select>
          </div>
          <button className="btn-primary">Add</button>
        </form>
      )}

      {error && <p className="alert-error" role="alert">{error}</p>}

      {!people ? (
        <div className="card"><LoadingBlock rows={3} /></div>
      ) : people.length === 0 ? (
        <p className="card text-sm text-slate-600">No staff yet.</p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {people.map((p) => (
            <li key={p.id} className="card space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{nameOf(p)}{p.id === selfId ? " (you)" : ""}</p>
                  <p className="truncate text-sm text-slate-500">{p.email}</p>
                </div>
                <span className={`pill ${STATUS_PILL[p.status]}`}>{STATUS_LABEL[p.status]}</span>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Roles</p>
                <div className="flex flex-wrap gap-2">
                  {STAFF_ROLES.map((r) => (
                    <Toggle
                      key={r}
                      label={ROLE_LABEL[r]}
                      on={p.roles.includes(r)}
                      disabled={!isSuper || (p.id === selfId && r === "super_admin")}
                      onChange={(on) =>
                        run(
                          () => supabase.rpc("set_role", { p_user_id: p.id, p_role: r, p_granted: on }),
                          `${ROLE_LABEL[r]} ${on ? "given to" : "removed from"} ${p.first_name || p.email}.`,
                        )
                      }
                    />
                  ))}
                </div>
              </div>

              {p.roles.includes("facilitator") && (
                <div>
                  <p className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Runs classes</p>
                  <div className="flex flex-wrap gap-2">
                    {classes.map((c) => (
                      <Toggle
                        key={c.id}
                        label={c.name}
                        on={p.facilitatorClasses.includes(c.id)}
                        disabled={!isSuper}
                        onChange={(on) =>
                          run(
                            () => supabase.rpc("set_facilitator_class", { p_facilitator_id: p.id, p_class_id: c.id, p_granted: on }),
                            `Class access updated for ${p.first_name || p.email}.`,
                          )
                        }
                      />
                    ))}
                  </div>
                </div>
              )}

              {isSuper && p.id !== selfId && (
                <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                  {p.status === "active" ? (
                    confirmDeactivate === p.id ? (
                      <>
                        <span className="text-sm">Remove {p.first_name || "their"} access to staff pages?</span>
                        <button
                          className="btn-danger min-h-9 px-3"
                          onClick={async () => {
                            setConfirmDeactivate(null);
                            await run(
                              () => supabase.rpc("set_account_status", { p_user_id: p.id, p_status: "deactivated", p_reason: "Staff access removed" }),
                              `${p.first_name || p.email} is deactivated and can no longer use staff pages.`,
                            );
                          }}
                        >
                          Yes, deactivate
                        </button>
                        <button className="btn-secondary min-h-9 px-3" onClick={() => setConfirmDeactivate(null)}>Cancel</button>
                      </>
                    ) : (
                      <button className="btn-secondary" onClick={() => setConfirmDeactivate(p.id)}>Deactivate</button>
                    )
                  ) : (
                    <button
                      className="btn-secondary"
                      onClick={() =>
                        run(
                          () => supabase.rpc("set_account_status", { p_user_id: p.id, p_status: "active", p_reason: "Staff access restored" }),
                          `${p.first_name || p.email} is active again.`,
                        )
                      }
                    >
                      Activate
                    </button>
                  )}
                  {!p.roles.includes("super_admin") && <ResetPassword userId={p.id} name={p.first_name || p.email} />}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
