"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { InternExportSection } from "@/lib/exports";
import { buildInternRegister, type InternForDay, type InternSigned } from "@/lib/intern";
import type { InternDay, Profile, Region } from "@/lib/types";

// Downloads run a few at a time so a big region doesn't flood the network.
async function inBatches<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  }
  return out;
}

// The intern register for one day, ready for the PDF or Excel backup.
// Returns nothing for staff who can't see interns (facilitators). With a
// region, only that region's section.
export async function loadInternRegister(
  supabase: SupabaseClient,
  day: string,
  withSignatures: boolean,
  regionId?: string,
): Promise<InternExportSection[]> {
  // everyone is loaded even for one region, so an intern who moved region
  // and signed under the old one isn't shown as absent in the new one
  const [profiles, days, regions] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, first_name, surname, employee_number, region_id, work_location, department, mentor_name, created_at")
      .eq("participant_type", "intern")
      .eq("status", "active"),
    supabase.from("intern_days").select("*").eq("day", day),
    supabase.from("regions").select("*"),
  ]);
  const err = profiles.error || days.error || regions.error;
  if (err) throw new Error(err.message);

  const regionById = new Map((regions.data as Region[]).map((r) => [r.id, r]));
  const region = (id: string | null) => {
    const r = id ? regionById.get(id) : undefined;
    return { regionName: r?.name ?? "No region", regionOrder: r?.sort_order ?? 999 };
  };
  const interns: InternForDay[] = (profiles.data as Profile[]).map((p) => ({
    id: p.id,
    firstName: p.first_name,
    surname: p.surname,
    employeeNumber: p.employee_number,
    ...region(p.region_id),
    workLocation: p.work_location ?? "",
    department: p.department ?? "",
    mentorName: p.mentor_name ?? "",
    // their South African sign-up date
    createdAt: new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date(p.created_at)),
  }));
  const signed: InternSigned[] = (days.data as InternDay[]).map((d) => ({
    internId: d.intern_id,
    signedAt: d.signed_at,
    signaturePath: d.signature_path,
    correctionReason: d.source === "admin" ? d.correction_reason : null,
    firstName: d.first_name_snapshot,
    surname: d.surname_snapshot,
    employeeNumber: d.employee_number_snapshot,
    ...region(d.region_id),
    workLocation: d.work_location_snapshot ?? "",
    department: d.department_snapshot ?? "",
    mentorName: d.mentor_name_snapshot ?? "",
  }));

  const wanted = regionId ? regionById.get(regionId)?.name : undefined;
  const register = buildInternRegister(day, interns, signed).filter((g) => !regionId || g.region === wanted);
  return Promise.all(
    register.map(async (g) => ({
      region: g.region,
      day,
      rows: await inBatches(g.rows, 8, async (r) => {
        let signature: Uint8Array | null = null;
        if (withSignatures && r.signaturePath) {
          const { data } = await supabase.storage.from("signatures").download(r.signaturePath);
          if (data) signature = new Uint8Array(await data.arrayBuffer());
        }
        return { ...r, signature };
      }),
    })),
  );
}
