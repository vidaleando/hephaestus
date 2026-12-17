// A PDF report of one programme cycle: a summary per main lift, estimated-1RM progression charts,
// every session with its sets and reps, and the notes made on each exercise. Loaded on demand.
import { jsPDF } from "jspdf";
import { autoTable, type CellDef, type RowInput } from "jspdf-autotable";
import italicUrl from "../assets/fonts/Barlow-Italic.ttf?url";
import regularUrl from "../assets/fonts/Barlow-Regular.ttf?url";
import semiBoldUrl from "../assets/fonts/Barlow-SemiBold.ttf?url";
import condensedUrl from "../assets/fonts/BarlowCondensed-Bold.ttf?url";
import { convert, estimated1RM, fmt, fmtDuration, fmtSigned, niceDate, sameExercise } from "./lifting";
import {
  cycleSuggestion,
  DAY_LIST,
  DELOAD,
  entryCycle,
  LIFT_NAMES,
  LIFTS,
  sessionDone,
  SESSIONS,
  setsFor,
  trainingMax,
  TRAINING_MAX_RATIO,
  weekLabel,
  type Day,
  type Lift,
  type Programme,
  type ProgrammeWeek,
  type TrainingMaxes,
  type Week,
} from "./programme";
import { daysBetween, fitDated, fitEquation, noFitReason, weeklyChange, type TrendModel } from "./regression";
import type { Entry } from "./types";

export interface ReportInput {
  entries: Entry[];
  cycle: number;
  /** The cycle in progress, whose maxes are the ones saved now. */
  currentCycle: number;
  maxes: TrainingMaxes;
  programme: Programme;
  /** The trend line drawn on the charts. */
  trend: TrendModel;
}

type RGB = [number, number, number];
const INK: RGB = [21, 25, 31];
const MUTED: RGB = [93, 102, 115];
const LINE: RGB = [214, 219, 227];
const ACCENT: RGB = [31, 79, 209];
const ACCENT_SOFT: RGB = [227, 234, 252];
const MISSED: RGB = [200, 51, 31];
const EARLIER: RGB = [160, 168, 180];

// A4 portrait, in mm
const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 15;
const CONTENT_W = PAGE_W - 2 * MARGIN;

const WEEKS: ProgrammeWeek[] = [1, 2, 3, DELOAD];

/** How each trend is fitted, in words and formulas the PDF font can set. d is days since the chart's first point. */
const TREND_METHODS: Record<TrendModel, string[]> = {
  linear: [
    "Dashed: the least-squares straight line ŷ = a + b·d through every point shown, where d is days since the chart's first point (its left date).",
    "b = cov(d, y) / var(d) is the change per day (×7 for a week), and a = mean(y) − b·mean(d) is the trend on that first day.",
  ],
  exponential: [
    "Dashed: the exponential trend ŷ = a·e^(b·d) through every point shown, where d is days since the chart's first point (its left date).",
    "It's a least-squares straight line through ln y: b = cov(d, ln y) / var(d) and a = e^(mean(ln y) − b·mean(d)), the trend on that first day. It grows (e^(7b) − 1) × 100% a week.",
  ],
  logistic: [
    "Dashed: the logistic trend ŷ = K / (1 + e^(−r·(d − d0))) through every point shown, where d is days since the chart's first point (its left date).",
    "K is the ceiling it levels off at, r how quickly it gets there, and d0 the day it's halfway. They're found step by step (Levenberg–Marquardt) to make the sum of (y − ŷ)² as small as possible. The weekly change is its slope r·ŷ·(1 − ŷ/K) × 7 at the latest point. When K is far above the points (over 1.5 × the highest), they aren't levelling off yet and K says little.",
  ],
};

export function reportFileName(cycle: number): string {
  return `hephaestus-cycle-${cycle}.pdf`;
}

const byLogged = (a: Entry, b: Entry) =>
  a.performed_on === b.performed_on ? (a.created_at < b.created_at ? -1 : 1) : a.performed_on < b.performed_on ? -1 : 1;

const isLift = (e: Entry, lift: Lift) => !!e.set_results && sameExercise(e.exercise, LIFT_NAMES[lift]);
const kg = (e: Entry) => convert(e.weight, e.unit, "kg");
const dayNumber = (iso: string) => Date.parse(iso + "T12:00:00Z") / 86_400_000;
const shortDate = (iso: string) => niceDate(iso, { day: "numeric", month: "short" });
const longDate = (iso: string) => niceDate(iso, { day: "numeric", month: "short", year: "numeric" });

function weightText(e: Entry): string {
  return e.weight === 0 ? "Bodyweight" : `${fmt(e.weight)} ${e.unit}`;
}

/** The training max a lift was run at in this cycle. Earlier cycles' maxes aren't stored, so
 *  they're worked back from the top-set weights logged (which were rounded to 2.5 kg). */
function cycleTrainingMax(input: ReportInput, lift: Lift, lifts: Entry[]): { kg: number; estimated: boolean } | null {
  if (input.cycle === input.currentCycle && input.maxes[lift] != null) {
    return { kg: trainingMax(input.maxes[lift]!), estimated: false };
  }
  const guesses = lifts
    .filter((e) => e.program_week != null)
    .map((e) => {
      const sets = setsFor(e.program_week as ProgrammeWeek);
      return kg(e) / (sets[sets.length - 1].percent / 100);
    })
    .sort((a, b) => a - b);
  if (!guesses.length) return null;
  const median = guesses[Math.floor(guesses.length / 2)];
  return { kg: Math.round(median * 2) / 2, estimated: true };
}

interface LiftSummary {
  lift: Lift;
  tm: { kg: number; estimated: boolean } | null;
  /** The latest + set in each working week. */
  plusSets: Partial<Record<Week, Entry>>;
  bestE1rm: number | null;
  previousBest: number | null;
}

function bestE1rm(entries: Entry[]): number | null {
  let best: number | null = null;
  for (const e of entries) {
    if (e.amrap_reps == null || e.amrap_reps <= 0) continue;
    const v = estimated1RM(kg(e), e.amrap_reps);
    if (best === null || v > best) best = v;
  }
  return best;
}

function summarise(input: ReportInput, lift: Lift): LiftSummary {
  const all = input.entries.filter((e) => isLift(e, lift));
  const mine = all.filter((e) => entryCycle(e) === input.cycle).sort(byLogged);
  const plusSets: Partial<Record<Week, Entry>> = {};
  for (const e of mine) {
    if (e.amrap_reps != null && e.program_week != null && e.program_week !== DELOAD) {
      plusSets[e.program_week as Week] = e;
    }
  }
  return {
    lift,
    tm: cycleTrainingMax(input, lift, mine),
    plusSets,
    bestE1rm: bestE1rm(mine),
    previousBest: bestE1rm(all.filter((e) => entryCycle(e) === input.cycle - 1)),
  };
}

// ---- Fonts ----

async function fontBase64(url: string): Promise<string> {
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Barlow, as in the app; jsPDF's built-in fonts can't show most non-Latin text in notes. */
async function addFonts(doc: jsPDF) {
  const fonts: [string, string, string, string][] = [
    [regularUrl, "Barlow-Regular.ttf", "Barlow", "normal"],
    [semiBoldUrl, "Barlow-SemiBold.ttf", "Barlow", "bold"],
    [italicUrl, "Barlow-Italic.ttf", "Barlow", "italic"],
    [condensedUrl, "BarlowCondensed-Bold.ttf", "BarlowCondensed", "bold"],
  ];
  const data = await Promise.all(fonts.map(([url]) => fontBase64(url)));
  fonts.forEach(([, file, family, style], i) => {
    doc.addFileToVFS(file, data[i]);
    doc.addFont(file, family, style);
  });
  doc.setFont("Barlow", "normal");
}

// ---- Drawing helpers ----

function heading(doc: jsPDF, text: string, y: number): number {
  doc.setFont("BarlowCondensed", "bold");
  doc.setFontSize(15);
  doc.setTextColor(...INK);
  doc.text(text.toUpperCase(), MARGIN, y);
  return y + 4;
}

/** Start a new page when fewer than `needed` mm are left. */
function ensureSpace(doc: jsPDF, y: number, needed: number): number {
  if (y + needed <= PAGE_H - MARGIN - 6) return y;
  doc.addPage();
  return MARGIN + 4;
}

/** Round, readable axis steps (1, 2, 2.5, 5 × 10ⁿ) giving about four gridlines. */
function niceTicks(min: number, max: number): number[] {
  const span = max - min || Math.max(1, Math.abs(max) * 0.1);
  const raw = span / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step / 2; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks.length > 1 ? ticks : [start - step, start, start + step];
}

interface ChartPoint {
  date: string;
  value: number;
  /** In the cycle the report is about (drawn in the accent colour). */
  current: boolean;
}

/** Estimated 1RM over time for one lift, with this cycle's stretch shaded and its points highlighted. */
function drawChart(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  points: ChartPoint[],
  model: TrendModel,
) {
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.25);
  doc.roundedRect(x, y, w, h, 2, 2, "S");

  doc.setFont("Barlow", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...INK);
  doc.text(title, x + 4, y + 6);
  doc.setFont("Barlow", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  doc.text("Est. 1RM (kg), best + set each day", x + w - 4, y + 6, { align: "right" });

  const plot = { x: x + 13, y: y + 11, w: w - 17, h: h - 29 };
  if (!points.length) {
    doc.setFontSize(9);
    doc.text("No + sets logged yet", plot.x + plot.w / 2, plot.y + plot.h / 2, { align: "center" });
    return;
  }

  const fit = fitDated(points, model);
  const first = points[0].date;
  const last = points[points.length - 1].date;
  const span = daysBetween(first, last);
  // The trend's path, as short straight pieces
  const curve = fit ? Array.from({ length: 41 }, (_, i) => ({ d: (span * i) / 40, v: fit.at((span * i) / 40) })) : [];
  const values = [...points.map((p) => p.value), ...curve.map((c) => c.v)];
  const ticks = niceTicks(Math.min(...values), Math.max(...values));
  const yMin = ticks[0];
  const yMax = ticks[ticks.length - 1];
  let tMin = dayNumber(points[0].date);
  let tMax = dayNumber(points[points.length - 1].date);
  if (tMax - tMin < 14) {
    const mid = (tMin + tMax) / 2;
    tMin = mid - 7;
    tMax = mid + 7;
  }
  const px = (iso: string) => plot.x + ((dayNumber(iso) - tMin) / (tMax - tMin)) * plot.w;
  const py = (v: number) => plot.y + plot.h - ((v - yMin) / (yMax - yMin)) * plot.h;

  // This cycle's stretch
  const mine = points.filter((p) => p.current);
  if (mine.length) {
    const left = Math.max(plot.x, px(mine[0].date) - 1.5);
    const right = Math.min(plot.x + plot.w, px(mine[mine.length - 1].date) + 1.5);
    doc.setFillColor(...ACCENT_SOFT);
    doc.rect(left, plot.y, right - left, plot.h, "F");
  }

  // Gridlines and value labels
  doc.setFontSize(7);
  doc.setTextColor(...MUTED);
  doc.setLineWidth(0.15);
  for (const t of ticks) {
    doc.setDrawColor(...LINE);
    doc.line(plot.x, py(t), plot.x + plot.w, py(t));
    doc.text(fmt(t), plot.x - 2, py(t) + 1, { align: "right" });
  }

  // Date labels: first and last + set
  doc.text(shortDate(first), px(first), plot.y + plot.h + 4.5, { align: points.length > 1 ? "left" : "center" });
  if (last !== first) doc.text(shortDate(last), px(last), plot.y + plot.h + 4.5, { align: "right" });

  // Line through every point, then this cycle's part over it
  const path = (ps: ChartPoint[], color: RGB, width: number) => {
    doc.setDrawColor(...color);
    doc.setLineWidth(width);
    for (let i = 1; i < ps.length; i++) doc.line(px(ps[i - 1].date), py(ps[i - 1].value), px(ps[i].date), py(ps[i].value));
  };
  path(points, EARLIER, 0.4);
  const start = points.findIndex((p) => p.current);
  if (start >= 0) path(points.slice(Math.max(0, start - 1)).filter((p, i) => i === 0 || p.current), ACCENT, 0.6);

  for (const p of points) {
    doc.setFillColor(...(p.current ? ACCENT : EARLIER));
    doc.circle(px(p.date), py(p.value), p.current ? 0.9 : 0.6, "F");
  }

  // Least-squares trend over every point shown, and its equation
  const textY = y + h - 7.5;
  doc.setFontSize(7.5);
  if (!fit) {
    doc.setTextColor(...MUTED);
    doc.text(noFitReason(model, points), x + 4, textY);
    return;
  }
  const dayX = (d: number) => plot.x + ((dayNumber(first) + d - tMin) / (tMax - tMin)) * plot.w;
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.3);
  doc.setLineDashPattern([1.2, 1], 0);
  doc.lines(
    curve.slice(1).map((c, i) => [dayX(c.d) - dayX(curve[i].d), py(c.v) - py(curve[i].v)]),
    dayX(0),
    py(curve[0].v),
  );
  doc.line(x + 4, textY - 1, x + 8.4, textY - 1);
  doc.setLineDashPattern([], 0);
  doc.setTextColor(...INK);
  const r2 = fit.r2 === null ? "" : `    R² = ${fit.r2.toFixed(2)}`;
  doc.text(`${fitEquation(fit)}${r2}`, x + 10, textY);
  doc.setTextColor(...MUTED);
  doc.text(weeklyChange(fit, "kg"), x + 10, textY + 3.6);
}

/** One chart point per day (the best + set), from the first cycle up to this one. */
function chartPoints(input: ReportInput, lift: Lift): ChartPoint[] {
  const best = new Map<string, ChartPoint>();
  for (const e of input.entries) {
    const c = entryCycle(e);
    if (!isLift(e, lift) || c === null || c > input.cycle || e.amrap_reps == null || e.amrap_reps <= 0) continue;
    const point = { date: e.performed_on, value: estimated1RM(kg(e), e.amrap_reps), current: c === input.cycle };
    const prev = best.get(e.performed_on);
    if (!prev || point.value > prev.value) best.set(e.performed_on, point);
  }
  return [...best.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

// ---- Tables ----

const tableStyles = {
  theme: "plain" as const,
  margin: { left: MARGIN, right: MARGIN, top: MARGIN + 4, bottom: MARGIN + 6 },
  styles: {
    font: "Barlow",
    fontSize: 8.5,
    textColor: INK,
    cellPadding: { top: 1.6, bottom: 1.6, left: 2, right: 2 },
    lineColor: LINE,
    lineWidth: { bottom: 0.15 },
    valign: "top" as const,
  },
  headStyles: { fontStyle: "bold" as const, fillColor: ACCENT_SOFT, textColor: INK },
};

/** A table row of plain text and styled cells. */
type Cells = (string | CellDef)[];

function plusSetText(e: Entry | undefined): string {
  if (!e) return "–";
  return `${fmt(e.weight)} × ${e.amrap_reps}`;
}

function summaryTable(doc: jsPDF, summaries: LiftSummary[], y: number): number {
  const anyEstimated = summaries.some((s) => s.tm?.estimated);
  const body: RowInput[] = summaries.map((s) => {
    const weeks = ([1, 2, 3] as Week[])
      .filter((w) => s.plusSets[w]?.amrap_reps != null)
      .map((w) => ({ week: w, reps: s.plusSets[w]!.amrap_reps! }));
    const suggestion = s.tm ? cycleSuggestion(s.tm.kg / TRAINING_MAX_RATIO, weeks) : null;
    const change =
      s.bestE1rm !== null && s.previousBest !== null ? ` (${fmtSigned(s.bestE1rm - s.previousBest)})` : "";
    return [
      { content: LIFT_NAMES[s.lift], styles: { fontStyle: "bold" } },
      s.tm ? `${s.tm.estimated ? "~" : ""}${fmt(s.tm.kg)} kg` : "–",
      plusSetText(s.plusSets[1]),
      plusSetText(s.plusSets[2]),
      plusSetText(s.plusSets[3]),
      s.bestE1rm === null ? "–" : `${fmt(s.bestE1rm)} kg${change}`,
      suggestion
        ? `${fmtSigned(suggestion.low)} / ${fmtSigned(suggestion.average)} / ${fmtSigned(suggestion.high)}`
        : "–",
    ];
  });
  autoTable(doc, {
    ...tableStyles,
    startY: y,
    head: [["Lift", "Training max", "Week 1 + set", "Week 2 + set", "Week 3 + set", "Best est. 1RM", "TM change low / avg / high"]],
    body,
  });
  let end = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  doc.setFont("Barlow", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  const foot = [
    "+ sets as kg × reps. Best est. 1RM uses Brzycki; the change in brackets is against the previous cycle.",
    "TM change is the training-max change the + sets suggest for the next cycle, in kg.",
  ];
  if (anyEstimated) foot.push("~ Worked back from the weights you lifted, as earlier cycles' maxes aren't stored.");
  foot.forEach((line, i) => doc.text(line, MARGIN, end + 4 + i * 3.4));
  end += 4 + foot.length * 3.4;
  return end;
}

function liftRow(e: Entry, week: ProgrammeWeek): Cells {
  const sets = setsFor(week);
  const results = e.set_results ?? [];
  const outcome = sets
    .map((s, i) =>
      s.amrap ? `${e.amrap_reps ?? "–"} ${e.amrap_reps === 1 ? "rep" : "reps"}` : results[i] ? "Made" : "Missed",
    )
    .join(" · ");
  const e1rm = e.amrap_reps != null && e.amrap_reps > 0 ? `\nest. 1RM ${fmt(estimated1RM(kg(e), e.amrap_reps))} kg` : "";
  const missed =
    results.slice(0, sets.filter((s) => !s.amrap).length).some((r) => !r) ||
    (sets.some((s) => s.amrap) && (e.amrap_reps ?? 0) < sets[sets.length - 1].reps);
  return [
    { content: e.exercise, styles: { fontStyle: "bold" } },
    sets.map((s) => `${s.percent}% × ${s.reps}${s.amrap ? "+" : ""}`).join(" · ") + restLine(e),
    `${fmt(e.weight)} ${e.unit} top set`,
    {
      content: outcome + e1rm,
      styles: missed ? { textColor: MISSED } : {},
    },
  ];
}

/** An exercise with a fixed prescription; `last` is the final column (the result or date). */
function otherRow(e: Entry, last = "Done"): Cells {
  return [{ content: e.exercise, styles: { fontStyle: "bold" } }, `${e.sets} × ${e.reps}` + restLine(e), weightText(e), last];
}

/** The rests timed between sets, on a line of their own. */
function restLine(e: Entry): string {
  return e.rest_seconds ? `\nRest ${e.rest_seconds.map(fmtDuration).join(" · ")}` : "";
}

/** Add an exercise's row, with its note (if any) on a row of its own just below it. */
function addRow(rows: RowInput[], cells: Cells, e: Entry) {
  if (!e.notes) {
    rows.push(cells);
    return;
  }
  // No rule between the exercise and its note, so they read as one
  const unruled = { lineWidth: 0 };
  rows.push(
    cells.map((c): CellDef =>
      typeof c === "object"
        ? { ...c, styles: { ...c.styles, ...unruled } }
        : { content: c, styles: unruled },
    ),
  );
  const note: CellDef = {
    content: e.notes,
    colSpan: cells.length,
    styles: { fontStyle: "italic", textColor: MUTED, cellPadding: { top: 0, bottom: 2.2, left: 6, right: 2 } },
  };
  rows.push([note]);
}

/** Entries of one session, in programme order; the latest of each exercise if it was logged twice. */
function sessionEntries(programme: Programme, entries: Entry[], day: Day): Entry[] {
  const latest = new Map<string, Entry>();
  for (const e of [...entries].sort(byLogged)) latest.set(e.exercise.trim().toLowerCase(), e);
  const order = programme[day].map((i) => i.name.toLowerCase());
  const rank = (e: Entry) => {
    const i = order.indexOf(e.exercise.trim().toLowerCase());
    return i < 0 ? order.length : i;
  };
  return [...latest.values()].sort((a, b) => rank(a) - rank(b) || byLogged(a, b));
}

function sessionTable(doc: jsPDF, title: string, rows: RowInput[], y: number): number {
  y = ensureSpace(doc, y, 24);
  doc.setFont("Barlow", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...INK);
  doc.text(title, MARGIN, y + 4);
  autoTable(doc, {
    ...tableStyles,
    startY: y + 6,
    head: [["Exercise", "Sets × reps", "Weight", "Result"]],
    body: rows,
    columnStyles: { 0: { cellWidth: 38 }, 1: { cellWidth: 52 }, 2: { cellWidth: 30 } },
    rowPageBreak: "avoid",
  });
  return (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 7;
}

function dateSpan(entries: Entry[]): string {
  const dates = [...new Set(entries.map((e) => e.performed_on))].sort();
  if (!dates.length) return "";
  return dates.length === 1 ? longDate(dates[0]) : `${shortDate(dates[0])} – ${longDate(dates[dates.length - 1])}`;
}

// ---- Report ----

export async function buildCycleReport(input: ReportInput): Promise<Blob> {
  const { entries, cycle } = input;
  const mine = entries.filter((e) => entryCycle(e) === cycle).sort(byLogged);

  const doc = new jsPDF({ unit: "mm", format: "a4" });
  doc.setProperties({ title: `Hephaestus – Cycle ${cycle} report`, creator: "Hephaestus" });
  await addFonts(doc);

  // Title
  let y = MARGIN + 5;
  doc.setFont("BarlowCondensed", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...ACCENT);
  doc.text("HEPHAESTUS", MARGIN, y, { charSpace: 0.6 });
  y += 10;
  doc.setFontSize(28);
  doc.setTextColor(...INK);
  doc.text(`CYCLE ${cycle} REPORT`, MARGIN, y);
  y += 7;

  const { programme } = input;
  const done = SESSIONS.filter((s) => sessionDone(programme, entries, cycle, s.week, s.day)).length;
  const deloadDays = DAY_LIST.filter((d) => sessionDone(programme, entries, cycle, DELOAD, d)).length;
  const hasDeload = mine.some((e) => e.program_week === DELOAD);
  const facts = [
    dateSpan(mine),
    `${done} of ${SESSIONS.length} sessions done`,
    hasDeload ? `deload week ${deloadDays} of 3 days` : "",
    cycle === input.currentCycle ? "in progress" : "",
  ].filter(Boolean);
  doc.setFont("Barlow", "normal");
  doc.setFontSize(10);
  doc.setTextColor(...MUTED);
  doc.text(facts.join("  ·  "), MARGIN, y);
  y += 10;

  // Summary
  y = heading(doc, "Main lifts", y);
  y = summaryTable(doc, LIFTS.map((l) => summarise(input, l)), y);
  y += 8;

  // Progression charts, two by two
  const chartW = (CONTENT_W - 6) / 2;
  const chartH = 66;
  y = ensureSpace(doc, y, 6 + 2 * chartH + 30);
  y = heading(doc, "Progression", y);
  doc.setFont("Barlow", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  doc.text(`Cycle ${cycle} is shaded and in blue; earlier cycles in grey.`, MARGIN, y + 0.5);
  y += 3;
  LIFTS.forEach((lift, i) => {
    drawChart(
      doc,
      MARGIN + (i % 2) * (chartW + 6),
      y + Math.floor(i / 2) * (chartH + 6),
      chartW,
      chartH,
      LIFT_NAMES[lift],
      chartPoints(input, lift),
      input.trend,
    );
  });
  y += 2 * chartH + 6 + 6;

  // How the charts are worked out
  const methods = [
    "Each point is the day's best + set as an estimated 1-rep max (Brzycki): y = 36·w / (37 − r) for w kg × r reps (y = w at 1 rep; w·(1 + r/30) from 30 reps).",
    ...TREND_METHODS[input.trend],
    "R² = 1 − SSres / SStot: the share of the variation the trend explains, from 0 (no better than the average) to 1 (every point on it).",
  ];
  doc.setFont("Barlow", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  for (const line of methods) {
    const wrapped = doc.splitTextToSize(line, CONTENT_W) as string[];
    doc.text(wrapped, MARGIN, y);
    y += wrapped.length * 3.3 + 0.8;
  }
  y += 6;

  // Sessions
  y = ensureSpace(doc, y, 30);
  y = heading(doc, "Sessions", y);
  for (const week of WEEKS) {
    for (const day of DAY_LIST) {
      const session = mine.filter((e) => e.program_week === week && e.program_day === day);
      if (!session.length) continue;
      const rows: RowInput[] = [];
      for (const e of sessionEntries(programme, session, day)) {
        addRow(rows, e.set_results ? liftRow(e, week) : otherRow(e), e);
      }
      y = sessionTable(doc, `${weekLabel(week)} · Day ${day}  —  ${dateSpan(session)}`, rows, y);
    }
  }

  // Anything logged from the Log tab while the cycle ran
  if (mine.length) {
    const from = mine[0].performed_on;
    const to = mine[mine.length - 1].performed_on;
    const other = entries
      .filter((e) => e.program_week == null && e.performed_on >= from && e.performed_on <= to)
      .sort(byLogged);
    if (other.length) {
      y = ensureSpace(doc, y + 4, 30);
      y = heading(doc, "Other exercises", y);
      const rows: RowInput[] = [];
      for (const e of other) {
        addRow(rows, otherRow(e, shortDate(e.performed_on)), e);
      }
      autoTable(doc, {
        ...tableStyles,
        startY: y + 2,
        head: [["Exercise", "Sets × reps", "Weight", "Date"]],
        body: rows,
        columnStyles: { 0: { cellWidth: 38 }, 1: { cellWidth: 52 }, 2: { cellWidth: 30 } },
        rowPageBreak: "avoid",
      });
    }
  }

  // Footer on every page
  const pages = doc.getNumberOfPages();
  const generated = longDate(new Date().toLocaleDateString("en-CA"));
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont("Barlow", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(`Hephaestus · Cycle ${cycle} report · made ${generated}`, MARGIN, PAGE_H - MARGIN + 4);
    doc.text(`Page ${p} of ${pages}`, PAGE_W - MARGIN, PAGE_H - MARGIN + 4, { align: "right" });
  }

  return doc.output("blob");
}
