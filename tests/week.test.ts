import { describe, expect, it } from "vitest";
import { internWeek, learnerWeek, mondayOf, weekDays } from "@/lib/week";

describe("week strip", () => {
  it("finds the Monday of a week, with weekends belonging to the week just ended", () => {
    expect(mondayOf("2026-12-15")).toBe("2026-12-14"); // Tuesday
    expect(mondayOf("2026-12-14")).toBe("2026-12-14"); // Monday
    expect(mondayOf("2026-12-19")).toBe("2026-12-14"); // Saturday
    expect(mondayOf("2026-12-20")).toBe("2026-12-14"); // Sunday
    expect(mondayOf("2027-01-01")).toBe("2026-12-28"); // across the year end
  });

  it("lists Monday to Friday", () => {
    expect(weekDays("2026-12-16").map((d) => `${d.short} ${d.day}`)).toEqual([
      "Mon 2026-12-14", "Tue 2026-12-15", "Wed 2026-12-16", "Thu 2026-12-17", "Fri 2026-12-18",
    ]);
  });

  it("shows a learner's registers, with today and days without a register marked plainly", () => {
    const week = learnerWeek("2026-12-16", [
      { day: "2026-12-14", status: "signed", late: false },
      { day: "2026-12-15", status: "signed", late: true },
    ]);
    expect(week.map((d) => d.label)).toEqual(["Signed", "Late", "Today", "—", "—"]);
    expect(learnerWeek("2026-12-16", [{ day: "2026-12-14", status: "absent", late: null }])[0].tone).toBe("absent");
  });

  it("marks an intern's missed past weekdays absent, but not before they joined", () => {
    const week = internWeek("2026-12-17", "2026-12-15", ["2026-12-15"]);
    expect(week.map((d) => d.label)).toEqual(["—", "Present", "Absent", "Today", "—"]);
  });
});
