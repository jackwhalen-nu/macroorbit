/**
 * The SNAPSHOT text given to Claude for one currency: the snapshot's own numbers, in plain words,
 * with directions spelled out so a sign can't be misread. It is also the ONLY list of numbers a
 * summary may use: scripts/summaries/checks.ts compares every figure in a draft against this text.
 */
import { fmtDate, fmtSigned, fmtSpot } from "../../lib/format";
import type { GCurrency, GField } from "../../lib/globe-data";
import type { CpiRelease } from "../../lib/panel";

export interface BriefOptions {
  cpiRelease?: CpiRelease | null;
}

export function buildBrief(c: GCurrency, o: BriefOptions = {}): string {
  const lines: string[] = [];
  const add = (label: string, value: string) => lines.push(`- ${label}: ${value}`);
  const field = (label: string, f: GField, render: (v: number) => string) => {
    if (f.v === null) add(label, `not available (${f.missing ?? "no value"})`);
    else add(label, `${render(f.v)} (as of ${fmtDate(f.asOf)})`);
  };

  add("Currency", `${c.name} (${c.code})`);
  add("Central bank", `${c.centralBank} (${c.cbShort})`);

  if (c.code === "USD") add("Spot", "none: USD is the base currency every other one is measured against, so write about the dollar broadly, without index levels");
  else {
    const [base, quote] = c.pair!.split("/");
    field(`Spot ${c.pair}`, c.spot, (v) => `${fmtSpot(v)}, meaning ${fmtSpot(v)} ${quote} per 1 ${base}`);
    const mv = (label: string, v: number | null, from: string | null) =>
      add(label, v === null ? "not available" : `${fmtSigned(v, 2, "%")} vs USD since ${fmtDate(from)}: ${c.code} ${v > 0 ? "STRENGTHENED" : v < 0 ? "WEAKENED" : "was flat"}`);
    mv("1-day move", c.moves["1d"], c.moves.from["1d"]);
    mv("1-month move", c.moves["1m"], c.moves.from["1m"]);
    mv("Year-to-date move", c.moves.ytd, c.moves.from.ytd);
    if (c.history.values.length > 1) {
      const lo = Math.min(...c.history.values);
      const hi = Math.max(...c.history.values);
      const usdBase = c.pair!.startsWith("USD/");
      add(`1-year range of ${c.pair}`, `${fmtSpot(lo)} to ${fmtSpot(hi)} (${c.code} is strongest at the ${usdBase ? "low" : "high"} end)`);
    }
  }

  const p = c.policy;
  field("Policy rate", p, (v) => `${v}% (${p.rateName})`);
  if (p.lastChange) add("Last rate change in the data", `${p.lastChange.direction} of ${Math.abs(p.lastChange.bp)} bp on ${fmtDate(p.lastChange.date)}`);
  if (p.lastDecision) add("Last decision in the data", `${p.lastDecision.direction} on ${fmtDate(p.lastDecision.date)}`);
  add("Next scheduled decision", p.nextMeeting ? `${p.nextMeeting} (${fmtDate(p.nextMeeting)})` : "none on file");
  field("Inflation (CPI, year over year)", c.cpi, (v) => `${v}%`);
  add("Inflation target", c.target.v === null ? "no formal numeric target" : `${c.target.v}%${c.target.low !== null && c.target.high !== null ? ` (range ${c.target.low}% to ${c.target.high}%)` : ""}`);
  field("Inflation minus target", c.inflationGap, (v) => fmtSigned(v, 2, " percentage points"));
  field("Real policy rate (policy rate minus CPI)", c.realRate, (v) => fmtSigned(v, 2, "%"));
  if (c.code !== "USD") field("Carry vs USD (policy rate minus the US policy rate)", c.carry, (v) => fmtSigned(v, 2, " percentage points"));
  field("10-year government yield", c.yield10y, (v) => `${v}%`);
  field("GDP growth", c.gdp, (v) => `${v}%`);
  field("Current account", c.currentAccount, (v) => `${fmtSigned(v, 1, "% of GDP")} (${v > 0 ? "surplus" : "deficit"})`);
  if (o.cpiRelease) add("Next CPI release", `${fmtDate(o.cpiRelease.date)} (for ${o.cpiRelease.period})`);
  if (c.ndf) add("Offshore market", "trades offshore as non-deliverable forwards (NDFs)");
  if (c.ndfNote) add("Offshore market", "onshore CNY is restricted; offshore CNH is deliverable");

  const stale = [
    ["policy rate", p.stale],
    ["spot", c.spot.stale],
    ["inflation", c.cpi.stale],
  ].filter((x): x is [string, string] => !!x[1]);
  if (stale.length) {
    lines.push("", "KNOWN GAPS IN THIS DATA:");
    for (const [what, why] of stale) lines.push(`- The ${what} may be out of date: ${why}.`);
    lines.push("- If the news shows a newer decision or figure, say what happened in words (for example \"has since hiked\") and do not give the new number.");
  }
  return lines.join("\n");
}
