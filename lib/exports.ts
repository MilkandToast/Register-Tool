"use client";

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatDate, formatDateTime, formatTime } from "@/lib/format";

export interface ExportRow {
  firstName: string;
  surname: string;
  employeeNumber: string | null;
  status: string; // signed | absent | excused | none
  signedAt: string | null;
  isLate: boolean | null;
  signature: Uint8Array | null;
}

export interface ExportSession {
  className: string;
  sessionDate: string;
  label: string | null;
  openedAt: string;
  closedAt: string | null;
  openedBy: string;
  closedBy: string | null;
  rows: ExportRow[];
}

function statusLabel(r: ExportRow): string {
  if (r.status === "signed") return r.isLate ? "Signed (late)" : "Signed";
  if (r.status === "excused") return "Excused";
  if (r.status === "absent") return "Absent";
  return "Not signed";
}

// A4 register, one or more sessions, each starting on a new page.
export async function buildRegisterPdf(sessions: ExportSession[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(sessions.length === 1 ? `Attendance register ${sessions[0].className} ${sessions[0].sessionDate}` : "Attendance registers");
  pdf.setCreator("TCM Attendance");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const generated = formatDateTime(new Date().toISOString());

  const W = 595.28;
  const H = 841.89;
  const M = 36;
  const cols = [
    { title: "#", w: 22 },
    { title: "Name", w: 88 },
    { title: "Surname", w: 98 },
    { title: "Employee no.", w: 72 },
    { title: "Signed at", w: 56 },
    { title: "Status", w: 70 },
    { title: "Signature", w: W - 2 * M - 406 },
  ];
  const rowH = 26;

  const text = (page: PDFPage, s: string, x: number, y: number, size = 9, f: PDFFont = font, color = rgb(0.1, 0.1, 0.15)) => {
    let str = s;
    // keep text inside its cell
    while (str.length > 1 && f.widthOfTextAtSize(str, size) > 400) str = str.slice(0, -1);
    page.drawText(str, { x, y, size, font: f, color });
  };
  const fit = (s: string, maxW: number, size: number, f: PDFFont) => {
    let str = s;
    while (str.length > 1 && f.widthOfTextAtSize(str, size) > maxW) str = str.slice(0, -2) + "…";
    return str;
  };

  for (const session of sessions) {
    let page = pdf.addPage([W, H]);
    let y = H - M;

    const header = (first: boolean) => {
      text(page, "TCM", M, y - 14, 18, bold, rgb(0.12, 0.31, 0.55));
      text(page, "Digital Classroom Attendance Register", M + 52, y - 12, 12, bold);
      y -= 34;
      if (first) {
        const lines: [string, string][] = [
          ["Class", session.className],
          ["Date", formatDate(session.sessionDate) + (session.label ? ` · ${session.label}` : "")],
          ["Register opened", `${formatTime(session.openedAt)} by ${session.openedBy}`],
          ["Register closed", session.closedAt ? `${formatTime(session.closedAt)} by ${session.closedBy ?? ""}` : "Still open when exported"],
        ];
        for (const [k, v] of lines) {
          text(page, k, M, y, 9, bold);
          text(page, v, M + 96, y, 9);
          y -= 13;
        }
        y -= 6;
      } else {
        text(page, `${session.className} · ${formatDate(session.sessionDate)} (continued)`, M, y, 9);
        y -= 16;
      }
      // table header
      page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 18, color: rgb(0.92, 0.94, 0.97) });
      let x = M + 4;
      for (const c of cols) {
        text(page, c.title, x, y, 8, bold);
        x += c.w;
      }
      y -= 14;
    };

    header(true);
    for (const [i, r] of session.rows.entries()) {
      if (y - rowH < M + 40) {
        page = pdf.addPage([W, H]);
        y = H - M;
        header(false);
      }
      const base = y - rowH + 9;
      const cells = [
        String(i + 1),
        r.firstName,
        r.surname,
        r.employeeNumber ?? "",
        r.status === "signed" ? formatTime(r.signedAt) : "",
        statusLabel(r),
      ];
      let x = M + 4;
      cells.forEach((c, ci) => {
        text(page, fit(c, cols[ci].w - 6, 9, font), x, base, 9, font,
          r.status === "signed" || ci < 4 ? rgb(0.1, 0.1, 0.15) : rgb(0.6, 0.1, 0.1));
        x += cols[ci].w;
      });
      if (r.signature) {
        try {
          const img = await pdf.embedPng(r.signature);
          const maxW = cols[6].w - 8;
          const maxH = rowH - 4;
          const scale = Math.min(maxW / img.width, maxH / img.height);
          page.drawImage(img, { x, y: y - rowH + 2, width: img.width * scale, height: img.height * scale });
        } catch {
          text(page, "(signature unreadable)", x, base, 8);
        }
      } else {
        text(page, "—", x, base, 9, font, rgb(0.6, 0.6, 0.6));
      }
      page.drawLine({ start: { x: M, y: y - rowH }, end: { x: W - M, y: y - rowH }, thickness: 0.4, color: rgb(0.85, 0.87, 0.9) });
      y -= rowH;
    }

    // totals and verification
    if (y < M + 130) {
      page = pdf.addPage([W, H]);
      y = H - M;
    }
    y -= 18;
    const signed = session.rows.filter((r) => r.status === "signed").length;
    text(page, `Signed: ${signed} of ${session.rows.length}`, M, y, 10, bold);
    y -= 28;
    for (const role of ["Facilitator", "Manager"]) {
      text(page, `${role} verification — Name:`, M, y, 9);
      page.drawLine({ start: { x: M + 140, y: y - 2 }, end: { x: M + 300, y: y - 2 }, thickness: 0.5 });
      text(page, "Signature:", M + 310, y, 9);
      page.drawLine({ start: { x: M + 360, y: y - 2 }, end: { x: W - M, y: y - 2 }, thickness: 0.5 });
      y -= 26;
    }
    text(page, "Signing times are server-recorded in South African time (SAST). Signature images are as captured on the student's device;", M, y, 7, font, rgb(0.4, 0.4, 0.45));
    y -= 9;
    text(page, "this report does not constitute an advanced electronic signature.", M, y, 7, font, rgb(0.4, 0.4, 0.45));
  }

  // page numbers and generation time
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    p.drawText(`Generated ${generated} SAST`, { x: M, y: 18, size: 7, font, color: rgb(0.45, 0.45, 0.5) });
    const label = `Page ${i + 1} of ${pages.length}`;
    p.drawText(label, { x: W - M - font.widthOfTextAtSize(label, 7), y: 18, size: 7, font, color: rgb(0.45, 0.45, 0.5) });
  });

  return pdf.save();
}

export async function buildRegisterXlsx(sessions: ExportSession[]): Promise<ArrayBuffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "TCM Attendance";
  const ws = wb.addWorksheet("Attendance", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = [
    { header: "Date", key: "date", width: 12 },
    { header: "Session", key: "label", width: 14 },
    { header: "Class", key: "cls", width: 20 },
    { header: "Name", key: "first", width: 18 },
    { header: "Surname", key: "surname", width: 20 },
    { header: "Employee no.", key: "emp", width: 14 },
    { header: "Status", key: "status", width: 14 },
    { header: "Signed at (SAST)", key: "time", width: 16 },
    { header: "Late", key: "late", width: 8 },
    { header: "Signature captured", key: "sig", width: 18 },
  ];
  for (const s of sessions) {
    for (const r of s.rows) {
      ws.addRow({
        date: s.sessionDate,
        label: s.label ?? "",
        cls: s.className,
        first: r.firstName,
        surname: r.surname,
        emp: r.employeeNumber ?? "",
        status: statusLabel(r),
        time: r.status === "signed" ? formatTime(r.signedAt) : "",
        late: r.status === "signed" ? (r.isLate ? "Yes" : "No") : "",
        sig: r.signature || r.status === "signed" ? "Yes (see PDF)" : "No",
      });
    }
  }
  ws.getRow(1).font = { bold: true };
  ws.getColumn("emp").numFmt = "@";
  ws.autoFilter = { from: "A1", to: "J1" };
  return wb.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}

export function downloadBytes(bytes: Uint8Array | ArrayBuffer, filename: string, type: string) {
  const blob = new Blob([bytes as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface StudentListRow {
  firstName: string;
  surname: string;
  employeeNumber: string | null;
  email: string;
  cellphone: string | null;
  className: string;
  status: string;
  joined: string;
}

// The Admin > Students list (as filtered on screen) as a spreadsheet.
export async function buildStudentListXlsx(rows: StudentListRow[]): Promise<ArrayBuffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "TCM Attendance";
  const ws = wb.addWorksheet("Students", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = [
    { header: "Name", key: "first", width: 18 },
    { header: "Surname", key: "surname", width: 20 },
    { header: "Employee no.", key: "emp", width: 14 },
    { header: "Email", key: "email", width: 30 },
    { header: "Cellphone", key: "cell", width: 16 },
    { header: "Class", key: "cls", width: 20 },
    { header: "Status", key: "status", width: 14 },
    { header: "Joined", key: "joined", width: 14 },
  ];
  for (const r of rows) {
    ws.addRow({
      first: r.firstName,
      surname: r.surname,
      emp: r.employeeNumber ?? "",
      email: r.email,
      cell: r.cellphone ?? "",
      cls: r.className,
      status: r.status,
      joined: r.joined,
    });
  }
  ws.getRow(1).font = { bold: true };
  ws.getColumn("emp").numFmt = "@";
  ws.getColumn("cell").numFmt = "@";
  ws.autoFilter = { from: "A1", to: "H1" };
  return wb.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}
