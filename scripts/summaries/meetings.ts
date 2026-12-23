/**
 * Next-meeting check (SPEC.md §7). Claude reports a date; this file decides whether it is confirmed.
 * data/static/meetings.json changes only if the page is on the central bank's own website, Claude
 * really saw it, and the script finds that date written on the page itself. Anything less is listed
 * for a manual check.
 */
import { addDays } from "../../lib/dates";
import { nextDecision, type MeetingSchedule, type SummaryDraft } from "../../lib/schema";
import { normalizeUrl } from "./checks";

export type MeetingResult =
  | { kind: "ok" }
  | { kind: "not_found" }
  | { kind: "check"; note: string }
  | { kind: "update"; note: string; schedule: MeetingSchedule };

/** English, Spanish, Portuguese and Indonesian: the languages these banks publish dates in. */
const MONTHS: string[][] = [
  ["january", "jan", "enero", "janeiro", "januari"],
  ["february", "feb", "febrero", "fevereiro", "februari"],
  ["march", "mar", "marzo", "março", "maret"],
  ["april", "apr", "abril"],
  ["may", "mayo", "maio", "mei"],
  ["june", "jun", "junio", "junho", "juni"],
  ["july", "jul", "julio", "julho", "juli"],
  ["august", "aug", "agosto", "agustus"],
  ["september", "sept", "sep", "septiembre", "setiembre", "setembro"],
  ["october", "oct", "octubre", "outubro", "oktober"],
  ["november", "nov", "noviembre", "novembro"],
  ["december", "dec", "diciembre", "dezembro", "desember"],
];

/** Is this exact date, year included, written in the text? Handles two-day ranges ("26–27 January 2027"). */
export function textHasDate(text: string, iso: string): boolean {
  const [y, m, d] = iso.split("-").map(Number);
  const t = text.replace(/\s+/g, " ").toLowerCase();
  const mon = `(?:${MONTHS[m - 1].join("|")})\\.?`;
  const day = `0?${d}(?:st|nd|rd|th)?`;
  const before = `(?:\\d{1,2}(?:st|nd|rd|th)?\\s?(?:[-–/&]|and|to|y|e|dan)\\s?)?`;
  const mm = `0?${m}`;
  return [
    `\\b${mon} ${before}${day},? ${y}\\b`,
    `(?<!\\d)${before}${day}(?: of| de)? ${mon},?(?: of| de| del)? ${y}\\b`,
    `\\b${y}[-/.]${mm}[-/.]0?${d}(?!\\d)`,
    `(?<!\\d)0?${d}[/.]${mm}[/.]${y}\\b`,
  ].some((p) => new RegExp(p).test(t));
}

export const htmlToText = (html: string) =>
  html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&ndash;|&#8211;/g, "–");

const site = (url: string) => new URL(url).hostname.replace(/^www\./, "");

export async function checkNextMeeting(
  found: SummaryDraft["next_meeting"],
  schedule: MeetingSchedule,
  o: { today: string; bankUrl: string; seen: Set<string>; fetchPage: (url: string) => Promise<string> },
): Promise<MeetingResult> {
  const onFile = nextDecision(schedule, o.today);
  // No published decision calendar (PBoC, MAS): nothing to keep in step.
  if (found.status === "matches_snapshot" || schedule.calendar_through === null) return { kind: "ok" };
  const { date, source_url: url } = found;
  if (found.status === "not_found" || !date || !url) return { kind: "not_found" };
  if (date === onFile) return { kind: "ok" };

  const was = onFile ?? "none on file";
  const manual = (why: string): MeetingResult => ({ kind: "check", note: `Claude found ${date} (on file: ${was}) at ${url}, not applied: ${why}` });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || date <= o.today || date > addDays(o.today, 200)) return manual("not a plausible next meeting date");
  let host: string;
  try {
    host = site(url);
  } catch {
    return manual("the link is not valid");
  }
  const bank = site(o.bankUrl);
  if (host !== bank && !host.endsWith(`.${bank}`)) return manual("the page is not on the central bank's own website");
  if (!o.seen.has(normalizeUrl(url))) return manual("Claude did not open or see that page in this run");
  let text: string;
  try {
    text = htmlToText(await o.fetchPage(url));
  } catch (e) {
    return manual(`the page couldn't be opened to confirm it (${e instanceof Error ? e.message : String(e)})`);
  }
  if (!textHasDate(text, date)) return manual("that date isn't readable on the page");

  // The page shows both dates, so one of them may be something else (minutes, a speech): let a person look.
  if (onFile && textHasDate(text, onFile)) return manual("the page also shows the date on file");
  if (onFile && Math.abs(Date.parse(date) - Date.parse(onFile)) > 21 * 86_400_000) return manual("too far from the date on file to be the same meeting");

  const decisions = [...new Set([...schedule.decisions.filter((d) => d !== onFile), date])].sort();
  const change = onFile ? `next decision moved from ${onFile} to ${date}` : `next decision ${date} added`;
  return {
    kind: "update",
    note: `${change} (${url})`,
    schedule: {
      ...schedule,
      decisions,
      calendar_through: date > schedule.calendar_through ? date : schedule.calendar_through,
      note: [schedule.note, `${change[0].toUpperCase()}${change.slice(1)} on ${o.today}, confirmed at ${url}`].filter(Boolean).join(" "),
      ...(onFile ? {} : { source_url: url }),
      checked: o.today,
    },
  };
}
