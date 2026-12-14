import { describe, expect, it } from "vitest";
import {
  addDays,
  buildInternRegister,
  internSignaturePath,
  isInternEmail,
  isValidMentorName,
  isWeekend,
  recentDays,
  type InternForDay,
  type InternSigned,
} from "@/lib/intern";

describe("intern rules", () => {
  it("accepts only TCM email addresses", () => {
    expect(isInternEmail("naledi@tcmacademy.co.za")).toBe(true);
    expect(isInternEmail(" Naledi@TCM.co.za ")).toBe(true);
    expect(isInternEmail("naledi@gmail.com")).toBe(false);
    expect(isInternEmail("naledi@tcm.co.za.evil.com")).toBe(false);
    expect(isInternEmail("naledi@mail.tcm.co.za")).toBe(false);
    expect(isInternEmail("@tcm.co.za")).toBe(false);
  });

  it("wants a mentor's name, not a staff number", () => {
    expect(isValidMentorName("Jane Doe")).toBe(true);
    expect(isValidMentorName("MAN12345")).toBe(false);
    expect(isValidMentorName("12345")).toBe(false);
    expect(isValidMentorName("J")).toBe(false);
  });

  it("builds the signature path", () => {
    expect(internSignaturePath("2026-12-14", "abc")).toBe("intern/2026-12-14/abc.png");
  });

  it("does date arithmetic and weekends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(isWeekend("2026-12-12")).toBe(true); // Saturday
    expect(isWeekend("2026-12-14")).toBe(false); // Monday
  });
});

describe("recentDays", () => {
  it("lists weekdays as absent unless signed, newest first, today only when signed", () => {
    // Mon 14 Dec; joined Wed 9 Dec; signed Thu 10 and Sat 12
    const days = recentDays("2026-12-14", "2026-12-09", ["2026-12-10", "2026-12-12"]);
    expect(days).toEqual([
      { day: "2026-12-12", status: "present" },
      { day: "2026-12-11", status: "absent" },
      { day: "2026-12-10", status: "present" },
      { day: "2026-12-09", status: "absent" },
    ]);
    expect(recentDays("2026-12-14", "2026-12-14", ["2026-12-14"])).toEqual([{ day: "2026-12-14", status: "present" }]);
  });

  it("stops at the limit", () => {
    expect(recentDays("2026-12-14", "2026-01-01", [], 5)).toHaveLength(5);
  });
});

describe("buildInternRegister", () => {
  const intern = (id: string, surname: string, region: string, order: number, createdAt = "2026-12-01T08:00:00Z"): InternForDay => ({
    id, firstName: "A", surname, employeeNumber: id.toUpperCase(), regionName: region, regionOrder: order,
    workLocation: "Site", department: "IT", mentorName: "Jane Doe", createdAt,
  });
  const interns = [
    intern("i1", "Zulu", "KZN", 4),
    intern("i2", "Khumalo", "Gauteng", 1),
    intern("i3", "Abrahams", "Gauteng", 1),
    intern("i4", "New", "Gauteng", 1, "2026-12-15T08:00:00Z"),
  ];
  const signed: InternSigned[] = [{
    internId: "i2", signedAt: "2026-12-14T07:00:00Z", signaturePath: "intern/2026-12-14/i2.png",
    firstName: "A", surname: "Khumalo", employeeNumber: "I2", regionName: "Gauteng", regionOrder: 1,
    workLocation: "Old site", department: "IT", mentorName: "Old Mentor",
  }];

  it("groups by region, sorts by surname, marks absent on weekdays", () => {
    const reg = buildInternRegister("2026-12-14", interns, signed);
    expect(reg.map((r) => r.region)).toEqual(["Gauteng", "KZN"]);
    expect(reg[0].rows.map((r) => [r.surname, r.status])).toEqual([["Abrahams", "absent"], ["Khumalo", "present"]]);
    // signed rows use the details from when they signed
    expect(reg[0].rows[1].workLocation).toBe("Old site");
    // someone who joined after the day is left out
    expect(reg[0].rows.find((r) => r.internId === "i4")).toBeUndefined();
  });

  it("lists only those who signed on a weekend", () => {
    const reg = buildInternRegister("2026-12-12", interns, []);
    expect(reg).toEqual([]);
  });
});
