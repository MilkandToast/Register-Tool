"use client";

import { useState } from "react";
import { isValidCellphone, normaliseCellphone } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";

export function CellphoneForm({ userId, initial }: { userId: string; initial: string }) {
  const [value, setValue] = useState(initial);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const cell = normaliseCellphone(value);
    if (!isValidCellphone(cell)) return setMsg({ kind: "error", text: "Enter a valid cellphone number." });
    setBusy(true);
    const { error } = await createClient().from("profiles").update({ cellphone: cell }).eq("id", userId);
    setBusy(false);
    if (error) setMsg({ kind: "error", text: error.message });
    else {
      setValue(cell);
      setMsg({ kind: "ok", text: "Cellphone number saved." });
    }
  }

  return (
    <form onSubmit={save} className="space-y-2">
      <label className="label" htmlFor="cell">Cellphone number</label>
      <div className="flex gap-2">
        <input id="cell" type="tel" className="input" value={value} onChange={(e) => setValue(e.target.value)} />
        <button className="btn-primary" disabled={busy}>Save</button>
      </div>
      {msg && <p className={msg.kind === "ok" ? "alert-success" : "alert-error"}>{msg.text}</p>}
    </form>
  );
}
