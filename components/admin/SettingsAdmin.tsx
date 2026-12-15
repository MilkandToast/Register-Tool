"use client";

import { useEffect, useState } from "react";
import { formatDateTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import { toast } from "sonner";
import { LoadingBlock } from "@/components/Loading";

interface Settings {
  office_latitude: number | null;
  office_longitude: number | null;
  radius_m: number;
  max_accuracy_m: number;
  default_grace_minutes: number;
  require_approval: boolean;
  require_staff_mfa: boolean;
  require_location: boolean;
  updated_at: string;
}

export function SettingsAdmin({ isSuper }: { isSuper: boolean }) {
  const [s, setS] = useState<Settings | null>(null);
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    createClient()
      .from("system_settings")
      .select("*")
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) return setMsg({ kind: "error", text: error.message });
        const row = data as Settings;
        setS(row);
        setLat(row?.office_latitude?.toString() ?? "");
        setLng(row?.office_longitude?.toString() ?? "");
      });
  }, []);

  function useHere() {
    setMsg({ kind: "info", text: "Finding your location..." });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude.toFixed(6));
        setLng(pos.coords.longitude.toFixed(6));
        setMsg({ kind: "info", text: `Location found, accurate to about ${Math.round(pos.coords.accuracy)} m. Check it, then save.` });
      },
      () => setMsg({ kind: "error", text: "Could not read this device's location." }),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!s) return;
    const la = lat.trim() === "" ? null : Number(lat);
    const lo = lng.trim() === "" ? null : Number(lng);
    if ((la !== null && (isNaN(la) || la < -90 || la > 90)) || (lo !== null && (isNaN(lo) || lo < -180 || lo > 180))) {
      return setMsg({ kind: "error", text: "Latitude must be between -90 and 90, longitude between -180 and 180." });
    }
    setBusy(true);
    const { data, error } = await createClient().rpc("update_settings", {
      p_office_latitude: la,
      p_office_longitude: lo,
      p_radius_m: s.radius_m,
      p_max_accuracy_m: s.max_accuracy_m,
      p_default_grace_minutes: s.default_grace_minutes,
      p_require_approval: s.require_approval,
      p_require_staff_mfa: s.require_staff_mfa,
      p_require_location: s.require_location,
      p_reason: reason.trim() || null,
    });
    setBusy(false);
    if (error) return setMsg({ kind: "error", text: error.message });
    setS(data as Settings);
    setReason("");
    setMsg(null);
    toast.success("Settings saved.");
  }

  if (!s) return msg ? <p className="alert-error">{msg.text}</p> : <LoadingBlock rows={4} />;
  const ro = !isSuper;
  const num = (key: "radius_m" | "max_accuracy_m" | "default_grace_minutes") => (e: React.ChangeEvent<HTMLInputElement>) =>
    setS({ ...s, [key]: Number(e.target.value) });

  return (
    <form onSubmit={save} className="card space-y-6">
      {s.office_latitude == null && s.require_location && (
        <p className="alert-error">The office location is not set, so no student can sign yet. Stand in the classroom with a phone and use the button below.</p>
      )}
      <fieldset className="space-y-3" disabled={ro}>
        <legend className="mb-1 text-base font-semibold">Office geofence</legend>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-brand-600" checked={s.require_location} onChange={(e) => setS({ ...s, require_location: e.target.checked })} />
          <span>
            Students must be inside the geofence to sign
            <span className="block text-xs text-slate-500">
              Leave this off so students can sign from a PC. The classroom code already proves they are in the room, and
              their location is still recorded whenever their device shares it.
            </span>
          </span>
        </label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="lat">Office latitude</label>
            <input id="lat" className="input" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="e.g. -26.107500" />
          </div>
          <div>
            <label className="label" htmlFor="lng">Office longitude</label>
            <input id="lng" className="input" inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} placeholder="e.g. 28.056700" />
          </div>
        </div>
        {!ro && <button type="button" className="btn-secondary" onClick={useHere}>Use this device&apos;s current location</button>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="radius">Allowed distance from office (m)</label>
            <input id="radius" type="number" min={10} max={5000} className="input" value={s.radius_m} onChange={num("radius_m")} />
          </div>
          <div>
            <label className="label" htmlFor="acc">Worst GPS accuracy accepted (m)</label>
            <input id="acc" type="number" min={5} max={1000} className="input" value={s.max_accuracy_m} onChange={num("max_accuracy_m")} />
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-3" disabled={ro}>
        <legend className="mb-1 text-base font-semibold">Rules</legend>
        <div className="max-w-xs">
          <label className="label" htmlFor="grace">Default minutes before a student is late</label>
          <input id="grace" type="number" min={0} max={240} className="input" value={s.default_grace_minutes} onChange={num("default_grace_minutes")} />
        </div>
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="size-5 shrink-0 accent-brand-600" checked={s.require_approval} onChange={(e) => setS({ ...s, require_approval: e.target.checked })} />
          New student accounts need approval before they can sign
        </label>
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="size-5 shrink-0 accent-brand-600" checked={s.require_staff_mfa} onChange={(e) => setS({ ...s, require_staff_mfa: e.target.checked })} />
          Staff must use two-step sign-in (recommended)
        </label>
      </fieldset>

      {!ro && (
        <div className="space-y-2">
          <input className="input" placeholder="Reason for the change (optional, for the audit log)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button className="btn-primary" disabled={busy}>{busy ? "Saving..." : "Save settings"}</button>
        </div>
      )}
      {msg && <p className={msg.kind === "ok" ? "alert-success" : msg.kind === "error" ? "alert-error" : "alert-info"}>{msg.text}</p>}
      <p className="text-xs text-slate-500">Last changed {formatDateTime(s.updated_at)}</p>
    </form>
  );
}
