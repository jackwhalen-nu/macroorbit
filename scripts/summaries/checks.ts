/**
 * Automatic checks on every draft (SPEC.md §7 sourcing rules). A prompt can ask for these; only code
 * can guarantee them:
 *  - every figure appears in the SNAPSHOT brief (rounding allowed), so no number comes from search
 *    results or the model;
 *  - every link is a page Claude really saw in this run, and each driver has a source other than
 *    WSJ / Bloomberg, whose content we don't use;
 *  - 3–5 sentences, and nothing that reads as a buy or sell call.
 */
import type { SummaryDraft } from "../../lib/schema";

// ---------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------

const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const DAY = "\\d{1,2}(?:st|nd|rd|th)?";
const DAYS = `${DAY}(?:\\s?(?:[-–/]|and|to)\\s?${DAY})?`;

/** Blank out things that contain digits but aren't market figures: dates, years, tenors, counts. */
function withoutDatesAndLabels(text: string): string {
  return text
    .replace(/\b\d{4}-\d{2}(?:-\d{2})?\b/g, " ")
    .replace(new RegExp(`\\b${MONTH}\\s+${DAYS}(?:,?\\s+(?:19|20)\\d{2})?\\b`, "gi"), " ")
    .replace(new RegExp(`\\b${DAYS}\\s+(?:of\\s+)?${MONTH}(?:,?\\s+(?:19|20)\\d{2})?\\b`, "gi"), " ")
    .replace(/\b(?:19|20)\d{2}(?:s|\s?[-–/]\s?\d{2,4})?\b(?!\s?(?:%|percent|per cent|bps?\b|basis|pp\b|percentage|points?\b))/g, " ")
    .replace(/\b[A-Za-z]+-?\d+\b/g, " ") // G10, Q4, CO2, COVID-19
    .replace(/\b\d+(?:\s?[-–]\s?|\s)(?:years?|months?|weeks?|days?|hours?|nations?|members?|countries|meetings?|quarters?)\b/gi, " ")
    .replace(/\b\d+(?:st|nd|rd|th)\b/gi, " ");
}

const UNIT = "%|percent\\b|per cent\\b|bps?\\b|basis[- ]points?\\b|pp\\b|percentage[- ]points?\\b|points?\\b|million\\b|billion\\b|trillion\\b|bn\\b|tn\\b";
const NUMBER = new RegExp(`([$€£¥₩₹₺₱฿])?\\s?(?<![\\w.,])(\\d{1,3}(?:,\\d{3})+|\\d+)(\\.\\d+)?(?:[\\s-]?(${UNIT}))?`, "gi");

interface Figure {
  raw: string;
  value: number;
  decimals: number;
  money: boolean;
  unit: string;
}

function figures(text: string): Figure[] {
  const out: Figure[] = [];
  for (const m of withoutDatesAndLabels(text).matchAll(NUMBER)) {
    const unit = (m[4] ?? "").toLowerCase();
    out.push({
      raw: m[0].trim(),
      value: Number(m[2].replace(/,/g, "") + (m[3] ?? "")),
      decimals: m[3] ? m[3].length - 1 : 0,
      money: !!m[1] || /million|billion|trillion|bn|tn/.test(unit),
      unit,
    });
  }
  // Spelled-out rate moves count too.
  for (const m of text.matchAll(/\b(quarter|half)[- ](?:of a )?(?:percentage[- ])?point/gi))
    out.push({ raw: m[0], value: m[1].toLowerCase() === "quarter" ? 25 : 50, decimals: 0, money: false, unit: "bp" });
  return out;
}

/**
 * Figures in `text` that are not in the brief. Signs are ignored: "down 3.5%" may quote −3.51%.
 * Rounding is fine except for policy rates and rate moves, which are quoted exactly (13.75%, never 13.8%).
 */
export function unknownFigures(text: string, brief: string): string[] {
  const known = brief
    .replace(/\u2212/g, "-")
    .split("\n")
    .flatMap((line) => figures(line).map((f) => ({ value: f.value, exact: /^- (?:Policy rate|Last rate change)/.test(line) })));
  const bad: string[] = [];
  for (const f of figures(text)) {
    if (!f.unit && !f.money && f.decimals === 0 && f.value <= 12) continue; // small counts: "two cuts", "a 7-2 vote"
    const step = 10 ** -f.decimals;
    const matches = known.some((k) => Math.abs(k.value - f.value) <= (k.exact ? 0 : step / 2) + 1e-9);
    if (!matches || (f.money && /million|billion|trillion|bn|tn/.test(f.unit))) bad.push(f.raw);
  }
  return [...new Set(bad)];
}

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

/** Same page, ignoring tracking parameters, fragments, "www." and a trailing slash. */
export function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|cmpid|ref$|taid$)/i.test(k)) u.searchParams.delete(k);
    return `${u.hostname.replace(/^www\./, "")}${decodeURI(u.pathname).replace(/\/$/, "")}${u.search}`.toLowerCase();
  } catch {
    return url;
  }
}

const onDomain = (url: string, domains: string[]) => {
  try {
    const h = new URL(url).hostname;
    return domains.some((d) => h === d || h.endsWith(`.${d}`));
  } catch {
    return false;
  }
};
/** Fine to link, but we never use their content (SPEC.md §7), so they can't be a driver's only source. */
export const NO_CONTENT = ["wsj.com", "bloomberg.com"];
/** User-written pages, live quote pages (the text changes daily) and broker or trading-signal sites. */
const NOT_A_SOURCE = [
  "wikipedia.org", "reddit.com", "x.com", "twitter.com", "youtube.com", "facebook.com", "instagram.com", "tiktok.com", "quora.com", "medium.com", "substack.com",
  "tradingeconomics.com", "tradingview.com", "xe.com", "wise.com", "exchangerates.org.uk", "investingcube.com", "finscans.com", "tmgm.com", "babypips.com", "dailyforex.com",
  "fxempire.com", "actionforex.com", "ig.com", "oanda.com", "forex.com", "octafx.com", "xtb.com", "vtmarkets.com", "capital.com", "ebc.com", "litefinance.org", "roboforex.com",
];

export function linkProblems(d: SummaryDraft, seen: Set<string>): string[] {
  const out: string[] = [];
  d.drivers.forEach((dr, i) => {
    const n = `driver ${i + 1}`;
    for (const s of dr.sources) {
      if (!/^https:\/\//.test(s.url)) out.push(`${n}: ${s.url} is not an https link`);
      else if (!seen.has(normalizeUrl(s.url))) out.push(`${n}: ${s.url} was not in your search results or fetched pages; cite only pages you saw`);
      else if (onDomain(s.url, NOT_A_SOURCE)) out.push(`${n}: ${s.url} is not an acceptable source; use a news organization, central bank or statistics office`);
    }
    if (dr.sources.length && dr.sources.every((s) => onDomain(s.url, NO_CONTENT))) out.push(`${n}: needs a source other than WSJ or Bloomberg`);
  });
  return out;
}

// ---------------------------------------------------------------------------
// Wording
// ---------------------------------------------------------------------------

export function countSentences(text: string): number {
  const clean = text.replace(/\b([A-Z])\.(?=[A-Z]\.)/g, "$1").replace(/\b(?:vs|approx|No|Dec|Nov|Oct|Sept?|Aug|Jan|Feb|Mar|Apr)\./g, (m) => m.slice(0, -1));
  return [...new Intl.Segmenter("en", { granularity: "sentence" }).segment(clean)].filter((s) => /\w/.test(s.segment)).length;
}

const ADVICE =
  /\b(?:we|i) (?:recommend|suggest|advise|favou?r|like)\b|\byou should\b|\binvestors should\b|\b(?:go|stay|get|be) (?:long|short)\b|\b(?:buy|sell) (?:the )?(?:dip|dips|rally|rallies|weakness|strength)\b|\btop pick\b|\bprice target\b|\bstop[- ]loss\b|\btake profits?\b/i;

/** Words that go stale the day after a summary is written. */
export const RELATIVE_DAY = /\b(?:today|yesterday|tomorrow|tonight|this week|last week|next week|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i;

/** Every problem with a draft, in words Claude can act on. Empty = it passes. */
export function draftProblems(d: SummaryDraft, brief: string, seen: Set<string>): string[] {
  const out: string[] = [];
  const parts: [string, string][] = [["summary", d.summary], ...d.drivers.map((x, i): [string, string] => [`driver ${i + 1}`, x.text]), ["watch_next", d.watch_next], ["desk_view", d.desk_view]];
  for (const [name, text] of parts) {
    const bad = unknownFigures(text, brief);
    if (bad.length) out.push(`${name}: ${bad.map((b) => `"${b}"`).join(", ")} ${bad.length > 1 ? "are" : "is"} not in SNAPSHOT; say it in words instead`);
    const advice = text.match(ADVICE);
    if (advice) out.push(`${name}: "${advice[0]}" reads as a recommendation; describe, don't advise`);
    const day = text.match(RELATIVE_DAY);
    if (day) out.push(`${name}: "${day[0]}" will be wrong when it's read later; give the date`);
    if (/https?:\/\//.test(text)) out.push(`${name}: put links in sources, not in the text`);
  }
  const n = countSentences(d.summary);
  if (n < 3 || n > 5) out.push(`summary: ${n} sentences; it must be 3 to 5`);
  return [...out, ...linkProblems(d, seen)];
}
