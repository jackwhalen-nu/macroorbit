/**
 * npm run check-data            compact table of all 30 currencies
 * npm run check-data -- BRL     every field for one currency, with source and as-of date
 *
 * Reads data/snapshot.json (validated) so you can spot-check numbers against a public source.
 * Markers: * = stale (shown with a label in the app), — = missing, n/a = not applicable.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Snapshot, type DataPoint, type SnapshotCurrency } from "../lib/schema";
import { printCoverage } from "./lib/report";

const snap = Snapshot.parse(JSON.parse(readFileSync(join(process.cwd(), "data", "snapshot.json"), "utf8")));
const pick = process.argv[2]?.toUpperCase();

const fmt = (p: { value: number | null; stale: boolean; not_applicable?: boolean }, digits: number, suffix = "") =>
  p.not_applicable ? "n/a" : p.value === null ? "—" : `${p.value.toFixed(digits)}${suffix}${p.stale ? "*" : ""}`;
const signed = (v: number | null) => (v === null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : " "}${Math.abs(v).toFixed(2)}`);
const spotDigits = (v: number) => (v >= 1000 ? 2 : v >= 20 ? 3 : 4);

if (!pick) {
  console.log(`MacroOrbit snapshot — as of ${snap.as_of_date} (generated ${snap.generated_at_utc})`);
  console.log("Moves: positive = currency strengthened vs USD. Rates in %. Forwards are theoretical, from policy rates.\n");
  const head = ["CCY", "PAIR", "SPOT", "AS OF", "1D %", "POLICY", "REAL", "CARRY", "3M FWD"];
  const rows: string[][] = snap.currencies.map((c) => [
    c.code,
    c.pair ?? "base",
    c.spot.value === null ? fmt(c.spot, 0) : fmt(c.spot, spotDigits(c.spot.value)),
    c.spot.as_of?.slice(5) ?? "",
    signed(c.moves_pct["1d"]),
    fmt(c.policy_rate, 3),
    fmt(c.real_rate, 2),
    fmt(c.carry_vs_usd, 2),
    c.forwards["3m"] ? `${c.forwards["3m"].outright.toFixed(spotDigits(c.forwards["3m"].outright))}${c.forwards.stale ? "*" : ""}` : c.forwards.not_applicable ? "n/a" : "—",
  ]);
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r: string[]) => r.map((x, i) => (i < 2 ? x.padEnd(widths[i]) : x.padStart(widths[i]))).join("  ");
  console.log(line(head));
  console.log(widths.map((w) => "─".repeat(w)).join("  "));
  for (const r of rows) console.log(line(r));
  console.log("\n* stale (see reasons below)   — missing   n/a not applicable");
  console.log("Tip: npm run check-data -- BRL   shows every field for one currency with its source.");
  printCoverage(snap);
} else {
  const c = snap.currencies.find((x) => x.code === pick);
  if (!c) {
    console.error(`No currency ${pick}. Try one of: ${snap.currencies.map((x) => x.code).join(" ")}`);
    process.exit(1);
  }
  showOne(c);
}

function showOne(c: SnapshotCurrency) {
  const row = (label: string, p: DataPoint, digits = 3, unit = "") => {
    const v = p.not_applicable ? "n/a" : p.value === null ? "—" : `${p.value.toFixed(digits)}${unit}`;
    const extra = p.value === null ? `  (${p.missing_reason})` : p.stale ? `  STALE: ${p.stale_reason}` : "";
    console.log(`  ${label.padEnd(22)} ${v.padStart(12)}   as of ${String(p.as_of ?? "—").padEnd(10)}  ${p.source}${extra}`);
    if (p.source_url) console.log(`  ${"".padEnd(22)} ${"".padStart(12)}   ${p.source_url}`);
  };
  console.log(`${c.code} — ${c.name} · ${c.pair ?? "base currency"}${c.ndf ? " · NDF" : ""} · ${c.central_bank.name}\n`);
  row("Spot", c.spot, c.spot.value ? spotDigits(c.spot.value) : 4);
  const m = c.moves_pct;
  console.log(`  ${"Moves (vs USD)".padEnd(22)} 1D ${signed(m["1d"])}%  1M ${signed(m["1m"])}%  YTD ${signed(m.ytd)}%   (from ${m.from["1d"] ?? "—"} / ${m.from["1m"] ?? "—"} / ${m.from.ytd ?? "—"})`);
  console.log(`  ${"1Y history".padEnd(22)} ${c.history_1y.length} daily points${c.history_1y.length ? ` (${c.history_1y[0][0]} → ${c.history_1y[c.history_1y.length - 1][0]})` : ""}`);
  row(`Policy rate`, c.policy_rate, 3, "%");
  const p = c.policy_rate;
  console.log(`  ${"".padEnd(22)} ${p.rate_name}${p.effective_from ? ` · announced, effective ${p.effective_from}` : ""}`);
  console.log(`  ${"".padEnd(22)} last change: ${p.last_change ? `${p.last_change.date} ${p.last_change.direction} ${p.last_change.bp > 0 ? "+" : ""}${p.last_change.bp}bp (effective ${p.last_change.effective})` : `none since ${p.no_change_since ?? "—"}`}`);
  console.log(`  ${"".padEnd(22)} last decision: ${p.last_decision ? `${p.last_decision.date} ${p.last_decision.direction}` : "—"} · next meeting: ${p.next_meeting ?? "not published"}`);
  row("CPI YoY", c.cpi_yoy, 2, "%");
  console.log(`  ${"Inflation target".padEnd(22)} ${(c.inflation_target.value === null ? "none" : `${c.inflation_target.value}%`).padStart(12)}   ${c.inflation_target.type}${c.inflation_target.band_low !== null ? ` (${c.inflation_target.band_low}–${c.inflation_target.band_high}%)` : ""} · ${c.inflation_target.index}`);
  row("Inflation vs target", c.inflation_vs_target, 2, "pp");
  row("Real rate", c.real_rate, 2, "%");
  row("Carry vs USD", c.carry_vs_usd, 2, "pp");
  const f = c.forwards;
  if (f["3m"] && f["12m"])
    console.log(`  ${"Forwards (theoretical)".padEnd(22)} 3M ${f["3m"].outright} (${f["3m"].points > 0 ? "+" : ""}${f["3m"].points} pts, ${f["3m"].days}d) · 12M ${f["12m"].outright} (${f["12m"].points > 0 ? "+" : ""}${f["12m"].points} pts)${f.stale ? `  STALE: ${f.stale_reason}` : ""}`);
  else console.log(`  ${"Forwards (theoretical)".padEnd(22)} ${f.not_applicable ? "n/a" : "—"}  (${f.missing_reason})`);
  row("GDP growth", c.gdp_growth, 2, "%");
  row("Current account", c.current_account_pct_gdp, 2, "% GDP");
  row("10Y yield", c.yield_10y, 3, "%");
}
