/**
 * Country panel model (SPEC.md §5): turns one currency's data into the panel's eight sections, in
 * order. Pure and testable; the React panel only renders it. Every row is either a value (with its
 * source and as-of date) or an explicit reason — nothing is left blank or made up.
 */
import { DIRECTION_LABEL } from "./overlays";
import { daysUntil, fmtDate, fmtSigned, fmtSpot } from "./format";
import { expandCompact, type GCurrency, type GField } from "./globe-data";
import type { SummaryItem } from "./schema";
import { DESK_VIEW, isSummaryOutdated } from "./summaries";

export interface CpiRelease {
  date: string;
  period: string;
  publisher: string;
  url: string;
}

export interface PanelRow {
  label: string;
  value: string;
  /** Second line: detail, or the reason a value is missing. */
  sub?: string;
  asOf?: string | null;
  source?: string;
  url?: string;
  stale?: string;
  missing?: boolean;
  /** For signed values: drives the ▲/▼ arrow (never color alone). */
  sign?: 1 | -1 | 0;
}

export interface FooterRow {
  label: string;
  source: string;
  asOf: string;
  url?: string;
}

/** The AI-written summary, or why there isn't one. */
export type Driving =
  | { available: false; note: string }
  | {
      available: true;
      updated: string;
      /** Older than 7 days when the page is viewed. */
      outdated: boolean;
      /** Set when the summary quotes numbers from an earlier snapshot than the one shown. */
      numbersFrom?: string;
      noFreshNews: boolean;
      summary: string;
      drivers: { text: string; sources: { title: string; url: string; site: string }[] }[];
      watchNext: string;
      deskView: string | null;
    };

export interface PanelModel {
  header: { place: string; currency: string; code: string; pair: string | null; ndf: boolean; ndfNote?: string; centralBank: string; euroMember: boolean };
  spot: { level: PanelRow; moves: PanelRow[]; history: [string, number][]; pairLabel: string | null };
  rates: PanelRow[];
  carry: { differential: PanelRow; forwards: PanelRow[]; label: string; note: string };
  macro: PanelRow[];
  driving: Driving;
  onDeck: PanelRow[];
  footer: FooterRow[];
}

const signOf = (v: number): 1 | -1 | 0 => (v > 0 ? 1 : v < 0 ? -1 : 0);

/** A row for a simple field: value, or n/a / no data with the reason. */
function fieldRow(label: string, f: GField, render: (v: number) => string, extra: Partial<PanelRow> = {}): PanelRow {
  if (f.v === null) return { label, value: f.na ? "n/a" : "No data", sub: f.missing ?? "no value", missing: true, ...extra };
  return { label, value: render(f.v), asOf: f.asOf, source: f.source, url: f.url, ...(f.stale ? { stale: f.stale } : {}), ...extra };
}

const pct = (d = 2) => (v: number) => `${v.toFixed(d)}%`;
const signedPct = (d = 2) => (v: number) => fmtSigned(v, d, "%");
const signedPp = (d = 2) => (v: number) => fmtSigned(v, d, " pp");

function buildDriving(s: SummaryItem | null | undefined, today: string, nowMs: number): Driving {
  if (!s) return { available: false, note: "No summary has been written for this currency yet." };
  return {
    available: true,
    updated: fmtDate(s.as_of),
    outdated: isSummaryOutdated(s.as_of, nowMs),
    ...(s.data_as_of !== today ? { numbersFrom: fmtDate(s.data_as_of) } : {}),
    noFreshNews: s.no_fresh_news,
    summary: s.summary,
    drivers: s.drivers.map((d) => ({ text: d.text, sources: d.sources.map((x) => ({ ...x, site: new URL(x.url).hostname.replace(/^www\./, "") })) })),
    watchNext: s.watch_next,
    deskView: DESK_VIEW ? s.desk_view : null,
  };
}

export function buildPanel(c: GCurrency, opts: { place: string; today: string; cpiRelease?: CpiRelease | null; summary?: SummaryItem | null; nowMs?: number }): PanelModel {
  const footer: FooterRow[] = [];
  const cite = (r: PanelRow) => {
    if (r.missing || !r.source) return r;
    footer.push({ label: r.label, source: r.source, asOf: fmtDate(r.asOf), url: r.url });
    return r;
  };

  // 1. Header
  const header = {
    place: opts.place,
    currency: c.name,
    code: c.code,
    pair: c.pair,
    ndf: c.ndf,
    ...(c.ndfNote ? { ndfNote: c.ndfNote } : {}),
    centralBank: c.centralBank,
    euroMember: c.code === "EUR",
  };

  // 2. Spot
  const level = cite(fieldRow("Spot", c.spot, fmtSpot, { sub: c.pair ?? undefined }));
  if (c.spot.v === null) level.sub = c.spot.missing;
  const moveRow = (label: string, v: number | null, from: string | null): PanelRow =>
    v === null
      ? { label, value: "—", sub: c.spot.na ? "USD is the base currency" : (c.moves.missing ?? "not enough history"), missing: true }
      : { label, value: fmtSigned(v, 2, "%"), sub: from ? `since ${fmtDate(from)}` : undefined, sign: signOf(v) };
  const moves = [moveRow("1D", c.moves["1d"], c.moves.from["1d"]), moveRow("1M", c.moves["1m"], c.moves.from["1m"]), moveRow("YTD", c.moves.ytd, c.moves.from.ytd)];

  // 3. Rates
  const p = c.policy;
  const policyRow = cite(
    fieldRow("Policy rate", p, (v) => `${v.toFixed(v % 1 ? (Math.round(v * 1000) % 10 ? 3 : 2) : 2)}%`, {
      sub: p.na ? undefined : `${p.rateName}${p.effectiveFrom ? ` · effective ${fmtDate(p.effectiveFrom)}` : ""}`,
    }),
  );
  if (p.v === null) policyRow.sub = p.missing;
  let lastDecision: PanelRow;
  if (p.na) lastDecision = { label: "Last decision", value: "n/a", sub: "no policy rate (see above)", missing: true };
  else if (p.lastDecision) {
    const ch = p.lastChange;
    lastDecision =
      p.lastDecision.direction === "hold"
        ? { label: "Last decision", value: `Hold · ${fmtDate(p.lastDecision.date)}`, sub: ch ? `last change ${fmtSigned(ch.bp, 0, " bp")} on ${fmtDate(ch.date)}` : p.noChangeSince ? `no change since ${fmtDate(p.noChangeSince)}` : undefined }
        : { label: "Last decision", value: `${DIRECTION_LABEL[p.lastDecision.direction]} ${ch ? fmtSigned(ch.bp, ch.bp % 1 ? 1 : 0, " bp") : ""} · ${fmtDate(p.lastDecision.date)}`.replace("  ", " "), sign: p.lastDecision.direction === "hike" ? 1 : -1 };
  } else if (p.lastChange) {
    lastDecision = { label: "Last change", value: `${DIRECTION_LABEL[p.lastChange.direction]} ${fmtSigned(p.lastChange.bp, p.lastChange.bp % 1 ? 1 : 0, " bp")} · ${fmtDate(p.lastChange.date)}`, sign: p.lastChange.direction === "hike" ? 1 : -1, sub: p.stale ? "last move in the data; the latest decision may not be in it yet" : "last move in the data" };
  } else if (p.noChangeSince) {
    lastDecision = { label: "Last change", value: "No change", sub: `since ${fmtDate(p.noChangeSince)} (start of the history checked)` };
  } else lastDecision = { label: "Last decision", value: "No data", sub: "no decision history", missing: true };
  const nextMeeting: PanelRow = p.nextMeeting
    ? { label: "Next meeting", value: fmtDate(p.nextMeeting), sub: `in ${daysUntil(opts.today, p.nextMeeting)} days` }
    : { label: "Next meeting", value: "Not published", sub: c.code === "CNY" ? "the PBoC has no pre-announced decision calendar" : "no official date on file yet", missing: true };
  const rates: PanelRow[] = [{ label: "Central bank", value: c.centralBank }, policyRow, lastDecision, nextMeeting];

  // 4. Carry and forwards
  const differential = cite(fieldRow("Rate differential vs USD", c.carry, signedPp(), { ...(c.carry.v !== null ? { sign: signOf(c.carry.v) } : {}) }));
  if (c.carry.na && p.na) differential.sub = "no policy rate to compare with the US";
  // Derived rows: point back to the stale input instead of repeating its full reason.
  const SEE_ABOVE = "uses a stale input (see the stale note above)";
  if (differential.stale) differential.stale = SEE_ABOVE;
  const fw = c.forwards;
  const fwRow = (label: string, q: { days: number; outright: number; points: number } | null): PanelRow =>
    q
      ? { label, value: fmtSpot(q.outright), sub: `${fmtSigned(q.points, pointDigits(q.points))} pts · ${q.days} days`, asOf: fw.asOf, source: fw.source, ...(fw.stale ? { stale: SEE_ABOVE } : {}) }
      : { label, value: fw.na ? "n/a" : "No data", sub: fw.na && p.na ? "needs a policy rate" : (fw.missing ?? "no forward"), missing: true };
  // Points in the pair's market convention (data/static/currencies.json "pip").
  const pointDigits = (pts: number) => (fw.pip !== null && fw.pip >= 1 ? 2 : Math.abs(pts) >= 1000 ? 0 : 1);
  const forwards = [cite(fwRow("3-month outright", fw.m3)), fwRow("12-month outright", fw.m12)];
  const quoteCcy = c.pair ? c.pair.split("/")[1] : null;
  const pipNote = fw.pip !== null && quoteCcy ? ` Points are in the market's convention: 1 point = ${fw.pip} ${quoteCcy}.` : "";
  const carry = {
    differential,
    forwards,
    label: "Theoretical, from policy rates",
    note:
      (c.ndf
        ? "Real forwards trade off market rates and can differ: cross-currency basis, and for NDF currencies offshore pricing can diverge from onshore."
        : "Real forwards trade off market rates and can differ (for example, cross-currency basis).") + pipNote,
  };

  // 5. Macro snapshot
  const target = c.target.v === null ? "no numeric target" : `target ${c.target.v}%${c.target.low !== null && c.target.high !== null ? ` (${c.target.low}–${c.target.high}%)` : ""}`;
  const indexNote = /^PCE/.test(c.target.index) ? "the Fed targets PCE inflation; this compares CPI" : c.target.index;
  const cpiRow = cite(fieldRow("CPI year-over-year", c.cpi, pct(2), { sub: c.cpi.v === null ? c.cpi.missing : `${target} · ${indexNote}` }));
  const gapRow = fieldRow("Inflation vs target", c.inflationGap, signedPp(), {
    ...(c.inflationGap.v !== null ? { sign: signOf(c.inflationGap.v) } : {}),
    sub: c.inflationGap.v === null ? (c.target.v === null ? "no formal numeric inflation target" : c.inflationGap.missing) : undefined,
  });
  const macro: PanelRow[] = [
    cpiRow,
    gapRow,
    fieldRow("Real policy rate", c.realRate, signedPct(), { ...(c.realRate.v !== null ? { sign: signOf(c.realRate.v) } : {}), sub: c.realRate.v === null ? c.realRate.missing : "policy rate − CPI" }),
    cite(fieldRow("GDP growth", c.gdp, signedPct(1), { sub: c.gdp.v === null ? c.gdp.missing : `real, ${c.gdp.asOf} (IMF WEO; may be an estimate)` })),
    cite(fieldRow("Current account", c.currentAccount, (v) => fmtSigned(v, 1, "% of GDP"), { ...(c.currentAccount.v !== null ? { sign: signOf(c.currentAccount.v) } : {}), sub: c.currentAccount.v === null ? c.currentAccount.missing : `${c.currentAccount.asOf}` })),
    cite(fieldRow("10-year yield", c.yield10y, pct(2), { sub: c.yield10y.v === null ? c.yield10y.missing : /^\d{4}-\d{2}$/.test(c.yield10y.asOf ?? "") ? "monthly average" : "daily" })),
  ];

  // 7. On deck
  const cpiNext: PanelRow = opts.cpiRelease
    ? { label: "Next CPI release", value: fmtDate(opts.cpiRelease.date), sub: `${opts.cpiRelease.period} · ${opts.cpiRelease.publisher}`, url: opts.cpiRelease.url }
    : { label: "Next CPI release", value: "Not on file", sub: "no official release date found yet", missing: true };
  const onDeck: PanelRow[] = [{ ...nextMeeting, label: "Next central bank meeting" }, cpiNext];
  if (opts.cpiRelease) footer.push({ label: "Next CPI release", source: opts.cpiRelease.publisher, asOf: "release calendar", url: opts.cpiRelease.url });
  footer.push({ label: "Inflation target", source: `official ${c.target.index} target framework`, asOf: c.target.v === null ? "no numeric target" : "official source", url: c.target.url });

  return {
    header,
    spot: { level, moves, history: expandCompact(c.history), pairLabel: c.pair },
    rates,
    carry,
    macro,
    driving: buildDriving(opts.summary, opts.today, opts.nowMs ?? Date.now()),
    onDeck,
    footer,
  };
}
