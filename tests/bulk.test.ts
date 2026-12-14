import { describe, expect, it } from "vitest";
import { appliesTo, bulkSummary, runBulk, type BulkTarget } from "@/lib/bulk";

const pendingWithClass: BulkTarget = { id: "a", status: "pending", classId: "sys" };
const pendingNoClass: BulkTarget = { id: "b", status: "pending", classId: null };
const active: BulkTarget = { id: "c", status: "active", classId: "tech" };
const gone: BulkTarget = { id: "d", status: "deactivated", classId: "sys" };

describe("appliesTo", () => {
  it("approves only waiting students that have or are given a class", () => {
    expect(appliesTo("approve", pendingWithClass)).toBe(true);
    expect(appliesTo("approve", pendingNoClass)).toBe(false);
    expect(appliesTo("approve", pendingNoClass, "sys")).toBe(true);
    expect(appliesTo("approve", active)).toBe(false);
  });
  it("moves only students who are not already in the class", () => {
    expect(appliesTo("assign", active, "sys")).toBe(true);
    expect(appliesTo("assign", gone, "sys")).toBe(false);
    expect(appliesTo("assign", active, null)).toBe(false);
  });
  it("deactivates and reactivates the right students", () => {
    expect(appliesTo("deactivate", active)).toBe(true);
    expect(appliesTo("deactivate", gone)).toBe(false);
    expect(appliesTo("reactivate", gone)).toBe(true);
    expect(appliesTo("reactivate", pendingWithClass)).toBe(false);
  });
});

describe("runBulk", () => {
  it("keeps going past failures and reports them", async () => {
    const seen: number[] = [];
    const r = await runBulk(
      [1, 2, 3, 4],
      async (n) => {
        if (n === 2) throw new Error("network");
        return { error: n === 3 ? { message: "nope" } : null };
      },
      (d) => seen.push(d),
    );
    expect(r.done).toEqual([1, 4]);
    expect(r.failed.map((f) => f.message)).toEqual(["network", "nope"]);
    expect(seen).toEqual([1, 2, 3, 4]);
  });
});

describe("bulkSummary", () => {
  it("says what happened in plain words", () => {
    expect(bulkSummary("approved", 3, 0, 0)).toBe("3 students approved.");
    expect(bulkSummary("approved", 1, 1, 2)).toBe(
      "1 student approved. 2 students skipped because it didn't apply to them. 1 student failed (details below).",
    );
  });
});
