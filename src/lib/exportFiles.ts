// Plain files for other apps: workouts and weigh-ins as CSV (spreadsheets, apps that import CSV),
// and training days as an .ics calendar (Google Calendar, Apple Calendar, Outlook).
import { convert, todayISO } from "./lifting";
import { entryCycle, weekLabel } from "./programme";
import type { Bodyweight, Entry } from "./types";
import { entryTonnage } from "./volume";

/** A CSV cell: quoted when needed, and text a spreadsheet would run as a formula kept as text. */
function cell(value: string | number | null | undefined): string {
  if (value == null) return "";
  let s = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const csv = (rows: (string | number | null | undefined)[][]) =>
  // Byte-order mark so Excel reads the file as UTF-8
  "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

const byDate = <T extends { created_at: string }>(date: (x: T) => string) => (a: T, b: T) =>
  date(a) === date(b) ? (a.created_at < b.created_at ? -1 : 1) : date(a) < date(b) ? -1 : 1;

export function workoutsCsv(entries: Entry[]): Blob {
  const rows = [...entries].sort(byDate((e) => e.performed_on)).map((e) => [
    e.performed_on,
    e.exercise,
    e.weight,
    e.unit,
    Math.round(convert(e.weight, e.unit, "kg") * 100) / 100,
    e.reps,
    e.sets,
    e.amrap_reps ?? null,
    e.set_results ? `${e.set_results.filter(Boolean).length}/${e.set_results.length}` : null,
    entryCycle(e),
    e.program_week == null ? null : weekLabel(e.program_week),
    e.program_day ?? null,
    Math.round(entryTonnage(e, "kg")),
    e.rest_seconds?.join(" ") ?? null,
    e.notes ?? null,
  ]);
  const head = [
    "Date", "Exercise", "Weight", "Unit", "Weight (kg)", "Reps", "Sets", "Plus set reps", "Sets made",
    "Cycle", "Week", "Day", "Tonnage (kg)", "Rests (s)", "Notes",
  ];
  return new Blob([csv([head, ...rows])], { type: "text/csv" });
}

export function bodyweightCsv(weights: Bodyweight[]): Blob {
  const rows = [...weights]
    .sort(byDate((w) => w.measured_on))
    .map((w) => [w.measured_on, w.weight, w.unit, Math.round(convert(w.weight, w.unit, "kg") * 100) / 100]);
  return new Blob([csv([["Date", "Weight", "Unit", "Weight (kg)"], ...rows])], { type: "text/csv" });
}

/** Text in an iCalendar value: backslash, comma, semicolon and newlines escaped. */
const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/[,;]/g, (c) => "\\" + c).replace(/\r?\n/g, "\\n");

/** Lines longer than 75 octets continue on the next line after a space (RFC 5545). */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  let limit = 75;
  while (new TextEncoder().encode(rest).length > limit) {
    let cut = limit;
    while (new TextEncoder().encode(rest.slice(0, cut)).length > limit) cut--;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
    limit = 74;
  }
  out.push(rest);
  return out.join("\r\n ");
}

const compactDate = (iso: string) => iso.replace(/-/g, "");
const nextDay = (iso: string) => {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() + 1);
  return d.toLocaleDateString("en-CA");
};

/** One all-day event per training day, listing what was done. */
export function trainingIcs(entries: Entry[]): Blob {
  const days = new Map<string, Entry[]>();
  for (const e of [...entries].sort(byDate((x) => x.performed_on))) {
    days.set(e.performed_on, [...(days.get(e.performed_on) ?? []), e]);
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Hephaestus//Training log//EN", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Hephaestus training"];
  for (const [date, list] of days) {
    const main = list.filter((e) => e.set_results).map((e) => e.exercise);
    const title = (main.length ? main : list.map((e) => e.exercise)).slice(0, 3).join(", ");
    const detail = list.map((e) => {
      const w = e.weight ? `${e.weight} ${e.unit}` : "bodyweight";
      return e.set_results && e.amrap_reps != null ? `${e.exercise}: ${w} × ${e.amrap_reps} (+ set)` : `${e.exercise}: ${w} × ${e.reps} × ${e.sets}`;
    });
    lines.push(
      "BEGIN:VEVENT",
      `UID:${date}@hephaestus`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compactDate(date)}`,
      `DTEND;VALUE=DATE:${compactDate(nextDay(date))}`,
      `SUMMARY:${icsText(`Workout: ${title}`)}`,
      `DESCRIPTION:${icsText(detail.join("\n"))}`,
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return new Blob([lines.map(fold).join("\r\n") + "\r\n"], { type: "text/calendar" });
}

export const exportName = (what: string, ext: string) => `Hephaestus ${what} ${todayISO()}.${ext}`;
