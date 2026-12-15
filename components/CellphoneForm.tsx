"use client";

import { useState } from "react";
import { isValidCellphone, normaliseCellphone } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import { toast } from "sonner";

export function CellphoneForm({ userId, initial }: { userId: string; initial: string }) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const cell = normaliseCellphone(value);
    if (!isValidCellphone(cell)) return setError("Enter a valid cellphone number.");
    setError("");
    setBusy(true);
    const { error: saveError } = await createClient().from("profiles").update({ cellphone: cell }).eq("id", userId);
    setBusy(false);
    if (saveError) setError(saveError.message);
    else {
      setValue(cell);
      toast.success("Cellphone number saved.");
    }
  }

  return (
    <form onSubmit={save} className="space-y-2">
      <label className="label" htmlFor="cell">Cellphone number</label>
      <div className="flex gap-2">
        <input id="cell" type="tel" className="input" value={value} onChange={(e) => setValue(e.target.value)} />
        <button className="btn-primary" disabled={busy}>Save</button>
      </div>
      {error && <p className="alert-error">{error}</p>}
    </form>
  );
}
