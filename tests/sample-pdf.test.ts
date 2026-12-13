import { readFileSync, writeFileSync } from "node:fs";
import { it } from "vitest";
import { buildRegisterPdf } from "@/lib/exports";

// Writes a sample register for a visual check: SAMPLE_PDF=/tmp/x.pdf npx vitest run sample
it.runIf(!!process.env.SAMPLE_PDF)("writes a sample register", async () => {
  const sig = new Uint8Array(readFileSync(process.env.SAMPLE_SIG!));
  const names = [["Sipho", "Dlamini"], ["Lerato", "Mokoena"], ["Thabo", "Nkosi"], ["Ayesha", "Patel"], ["Johan", "van der Merwe"], ["Nomsa", "Khumalo"]];
  const rows = Array.from({ length: 20 }, (_, i) => ({
    firstName: names[i % 6][0],
    surname: names[i % 6][1],
    employeeNumber: String(1000 + i).padStart(6, "0"),
    status: i === 3 ? "absent" : i === 7 ? "excused" : "signed",
    signedAt: new Date(Date.UTC(2026, 11, 14, 5, 52 + i, i * 3)).toISOString(),
    isLate: i > 17,
    signature: i === 3 || i === 7 ? null : sig,
  }));
  writeFileSync(
    process.env.SAMPLE_PDF!,
    await buildRegisterPdf([{ className: "System Support", sessionDate: "2026-12-14", label: "Morning", openedAt: "2026-12-14T05:50:00Z", closedAt: "2026-12-14T07:00:00Z", openedBy: "Facilitator Name", closedBy: "Facilitator Name", rows }]),
  );
});
