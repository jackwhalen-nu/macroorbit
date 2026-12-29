/**
 * npm run fetch-data [-- --fresh]
 *
 * Pulls every number MacroOrbit needs for the 30 covered currencies, computes the derived numbers,
 * validates the result with zod and writes data/snapshot.json. If validation fails, the last good
 * snapshot is left untouched and the script exits with an error.
 *
 * Rules (SPEC.md §6): every number has a value, as-of date and source, or is null with a reason.
 * Nothing is made up. When a fetch fails, the last good value is kept and labelled stale until it
 * passes its staleness limit (lib/staleness.ts).
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addDays, addMonths, todayUtc } from "../lib/dates";
import { forwardsForPair } from "../lib/forwards";
import { computeMoves, lastOnOrBefore, pairQuoteFromXxxPerUsd, type PairStyle } from "../lib/moves";
import {
  CurrenciesFile,
  InflationTargetsFile,
  ManualPolicyRatesFile,
  MeetingsFile,
  nextDecision,
  Snapshot,
  type CurrencyStatic,
  type DataPoint,
  type MeetingSchedule,
  type PolicyRate,
  type SnapshotCurrency,
} from "../lib/schema";
import { assessFreshness, keptSpotLag, type Lag } from "../lib/staleness";
import { loadEnv } from "./lib/env";
import { httpConfig, scrub } from "./lib/http";
import { FIELDS, type FetchContext, type Field, type Series } from "./providers/types";
import { NO_SOURCE, NOT_APPLICABLE, PROVIDERS, RATE_NAMES, SOURCE_PLAN } from "./sources";
import { printCoverage } from "./lib/report";

const ROOT = process.cwd();
const SNAPSHOT_PATH = join(ROOT, "data", "snapshot.json");
const readJson = (p: string) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));

loadEnv(ROOT);
if (process.argv.includes("--fresh")) httpConfig.cacheHours = 0;

const today = process.env.MACROORBIT_TODAY ?? todayUtc();
const ctx: FetchContext = {
  today,
  historyStart: addDays(addMonths(today, -13), -10), // a year, plus a month for 1-month moves on its first day
  log: (m) => console.log(scrub(m)),
};

const r4 = (x: number) => Number(x.toFixed(4));
const r3 = (x: number) => Number(x.toFixed(3));
const r2 = (x: number) => Number(x.toFixed(2));
const sig6 = (x: number) => Number(x.toPrecision(6));

// ---------------------------------------------------------------------------
// 1. Static data and the previous (last good) snapshot
// ---------------------------------------------------------------------------
const currencies = CurrenciesFile.parse(readJson("data/static/currencies.json")).currencies;
const targets = new Map(InflationTargetsFile.parse(readJson("data/static/inflation-targets.json")).targets.map((t) => [t.currency, t]));
const meetings = new Map(MeetingsFile.parse(readJson("data/static/meetings.json")).meetings.map((m) => [m.currency, m]));

/**
 * Bring an older snapshot up to the current shape before it is used for fallbacks, so a schema change
 * never silently switches fallbacks off. Add a step here whenever the snapshot shape changes.
 */
function migrate(raw: { currencies?: { code: string; forwards?: Record<string, unknown>; policy_rate?: Record<string, unknown>; [k: string]: unknown }[] }) {
  for (const c of raw.currencies ?? []) {
    // 2026-12-23: forwards.pip added (market forward-point convention).
    if (c.forwards && !("pip" in c.forwards)) c.forwards.pip = currencies.find((x) => x.code === c.code)?.pip ?? null;
    // 2026-12-24: history for the time slider added.
    c.history_prior ??= [];
    c.year_end_quotes ??= {};
    if (c.policy_rate) c.policy_rate.history_1y ??= [];
  }
  return raw;
}

let previous: Snapshot | null = null;
if (existsSync(SNAPSHOT_PATH)) {
  const p = Snapshot.safeParse(migrate(JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8"))));
  previous = p.success ? p.data : null;
  if (!p.success) {
    console.log("⚠ The existing data/snapshot.json doesn't validate, so it can't be used for fallbacks:");
    for (const i of p.error.issues.slice(0, 5)) console.log(`   - ${i.path.join(".")}: ${i.message}`);
  }
}
const prevOf = (code: string) => previous?.currencies.find((c) => c.code === code);

// ---------------------------------------------------------------------------
// 2. Fetch every field, trying each currency's sources in priority order
// ---------------------------------------------------------------------------
type Got = { series?: Series; provider?: string; errors: string[] };
const got: Record<Field, Map<string, Got>> = Object.fromEntries(FIELDS.map((f) => [f, new Map()])) as never;

console.log(`MacroOrbit fetch-data — ${today}${httpConfig.cacheHours ? ` (dev cache: ${httpConfig.cacheHours}h; use --fresh to bypass)` : ""}\n`);
for (const field of FIELDS) {
  const plan = SOURCE_PLAN[field];
  let pending = currencies.map((c) => c.code).filter((c) => plan[c]?.length);
  for (const c of pending) got[field].set(c, { errors: [] });
  for (let attempt = 0; pending.length; attempt++) {
    const byProvider = new Map<string, string[]>();
    for (const c of pending) {
      const pid = plan[c][attempt];
      if (pid) byProvider.set(pid, [...(byProvider.get(pid) ?? []), c]);
    }
    if (!byProvider.size) break;
    const next: string[] = [];
    for (const [pid, list] of byProvider) {
      const provider = PROVIDERS[pid];
      const res = await provider.fetch(field, list, ctx);
      const okList = list.filter((c) => res.series.has(c));
      for (const c of okList) Object.assign(got[field].get(c)!, { series: res.series.get(c), provider: pid });
      for (const c of list.filter((x) => !res.series.has(x))) {
        got[field].get(c)!.errors.push(res.errors.get(c) ?? `${pid}: no data`);
        next.push(c);
      }
      const failed = list.length - okList.length;
      ctx.log(`  ${field.padEnd(24)} ${provider.id.padEnd(11)} ${String(okList.length).padStart(2)} ok${failed ? `, ${failed} failed (${[...new Set(list.filter((x) => !res.series.has(x)).map((x) => res.errors.get(x) ?? "no data"))].join("; ").slice(0, 160)})` : ""}`);
    }
    pending = next;
  }
}

// Policy feeds that only give the current level (NBP, BNM): splice in BIS history for last-change.
{
  const need = [...got.policy_rate].filter(([, g]) => g.series?.currentOnly).map(([c]) => c);
  if (need.length) {
    const res = await PROVIDERS.bis.fetch("policy_rate", need, ctx);
    for (const c of need) {
      const cur = got.policy_rate.get(c)!.series!;
      const hist = res.series.get(c)?.points ?? [];
      const first = cur.points[0][0];
      cur.points = [...hist.filter(([d]) => d < first), ...cur.points];
    }
  }
}

// Known slips in a source's past rates, fixed from the central bank's own record.
for (const fix of ManualPolicyRatesFile.parse(readJson("data/static/policy-rates-manual.json")).corrections) {
  const s = got.policy_rate.get(fix.currency)?.series;
  if (s) s.points = s.points.map(([d, v]) => [d, d >= fix.from && d <= fix.to ? fix.value : v]);
}

// ---------------------------------------------------------------------------
// 3. Build each currency's entry
// ---------------------------------------------------------------------------
type Fresh = { status: "ok" | "stale" | "missing"; reason?: string };

function point(value: number | null, asOf: string | null, source: string, sourceUrl: string | undefined, f: Fresh): DataPoint {
  if (f.status === "missing" || value === null) {
    return { value: null, as_of: asOf, source, source_url: sourceUrl, stale: false, missing_reason: f.reason ?? "no value" };
  }
  return { value, as_of: asOf, source, source_url: sourceUrl, stale: f.status === "stale", ...(f.status === "stale" ? { stale_reason: f.reason } : {}) };
}

const missing = (reason: string, source = "—"): DataPoint => ({ value: null, as_of: null, source, stale: false, missing_reason: reason });
const notApplicable = (reason: string): DataPoint => ({ value: null, as_of: null, source: "—", stale: false, missing_reason: reason, not_applicable: true });

/** Generic "latest value" field: fetched → freshness; failed → last good value (stale) or null. */
function simpleField(field: Field, code: string, round: (x: number) => number): DataPoint {
  const na = NOT_APPLICABLE[field]?.[code];
  if (na) return notApplicable(na);
  if (!SOURCE_PLAN[field][code]?.length) return missing(NO_SOURCE[field] ?? "no source configured");
  const g = got[field].get(code)!;
  if (g.series?.points.length) {
    const [asOf, v] = g.series.points[g.series.points.length - 1];
    return point(round(v), asOf, g.series.source, g.series.sourceUrl, assessFreshness({ asOf, lag: g.series.lag, today }));
  }
  const prev = prevOf(code)?.[field as keyof SnapshotCurrency] as DataPoint | undefined;
  const why = g.errors.join(" | ");
  if (prev?.value != null && prev.as_of) {
    const lag: Lag = /^\d{4}$/.test(prev.as_of) ? { kind: "annual" } : /^\d{4}-\d{2}$/.test(prev.as_of) ? { kind: "monthly", months: 2 } : { kind: "daily", businessDays: 2 };
    return point(prev.value, prev.as_of, prev.source, prev.source_url, assessFreshness({ asOf: prev.as_of, lag, today, carriedOver: true, carriedReason: why }));
  }
  return missing(`could not fetch: ${why}`);
}

function spotField(c: CurrencyStatic): { spot: DataPoint; history: [string, number][] } {
  if (c.quote_style === "base") return { spot: notApplicable(NOT_APPLICABLE.spot!.USD), history: [] };
  const style = c.quote_style as PairStyle;
  const g = got.spot.get(c.code)!;
  if (g.series?.points.length) {
    const history = g.series.points.map(([d, v]) => [d, sig6(pairQuoteFromXxxPerUsd(v, style))] as [string, number]);
    const [asOf, v] = history[history.length - 1];
    return { spot: point(v, asOf, g.series.source, g.series.sourceUrl, assessFreshness({ asOf, lag: g.series.lag, today })), history };
  }
  const prev = prevOf(c.code);
  const why = g.errors.join(" | ");
  if (prev?.spot.value != null && prev.spot.as_of) {
    const f = assessFreshness({ asOf: prev.spot.as_of, lag: keptSpotLag(prev.spot.source), today, carriedOver: true, carriedReason: why });
    return { spot: point(prev.spot.value, prev.spot.as_of, prev.spot.source, prev.spot.source_url, f), history: f.status === "missing" ? [] : [...prev.history_prior, ...prev.history_1y] };
  }
  return { spot: missing(`could not fetch: ${why}`), history: [] };
}

/** The past year of a daily rate series, as the days it changed (see PolicyRate.history_1y). */
function yearOfChanges(points: [string, number][]): [string, number][] {
  const from = addMonths(today, -12);
  const start = lastOnOrBefore(points, from);
  const out: [string, number][] = start ? [[from, r4(start[1])]] : [];
  for (const [d, v] of points) if (d > from && d <= today && r4(v) !== out.at(-1)?.[1]) out.push([d, r4(v)]);
  return out;
}

/** Last quote of each past year still needed on the time slider; older runs supply what this one can't reach. */
function yearEndQuotes(code: string, history: [string, number][]): Record<string, number> {
  const out: Record<string, number> = {};
  const thisYear = Number(today.slice(0, 4));
  for (const y of [thisYear - 2, thisYear - 1].map(String)) {
    const p = lastOnOrBefore(history, `${y}-12-31`);
    const v = p && p[0] >= `${y}-12-20` ? p[1] : prevOf(code)?.year_end_quotes[y];
    if (v) out[y] = v;
  }
  return out;
}

function policyField(code: string, m: MeetingSchedule | undefined): PolicyRate {
  const rateName = RATE_NAMES[code] ?? "Policy rate";
  const base = { rate_name: rateName, last_change: null, last_decision: null, next_meeting: m ? nextDecision(m, today) : null, history_1y: [] as [string, number][] };
  const na = NOT_APPLICABLE.policy_rate?.[code];
  if (na) return { ...notApplicable(na), ...base };
  const g = got.policy_rate.get(code);
  const decisions = m?.decisions ?? [];
  const policyCtx = (source: string) => ({ decisions, calendarThrough: m?.calendar_through ?? null, source });

  if (!g?.series?.points.length) {
    const prev = prevOf(code)?.policy_rate;
    const why = g?.errors.join(" | ") ?? "no source";
    if (prev?.value != null && prev.as_of) {
      const f = assessFreshness({ asOf: prev.as_of, lag: { kind: "daily", businessDays: 7 }, today, carriedOver: true, carriedReason: why, policy: policyCtx(prev.source) });
      return { ...point(prev.value, prev.as_of, prev.source, prev.source_url, f), ...base, last_change: prev.last_change, last_decision: prev.last_decision, rate_name: prev.rate_name, history_1y: yearOfChanges(prev.history_1y) };
    }
    return { ...missing(`could not fetch: ${why}`), ...base };
  }

  const s = g.series;
  const pts = s.points;
  // Latest value, including an announced rate that takes effect after today (e.g. ECB: decided Thursday, effective Wednesday).
  const upToToday = pts.filter(([d]) => d <= today);
  const valueToday = upToToday.length ? upToToday[upToToday.length - 1][1] : pts[0][1];
  const latest = pts[pts.length - 1];
  const future = pts.find(([d, v]) => d > today && v !== valueToday);
  const asOf = latest[0] > today ? today : latest[0];

  // Last change and the decision it belongs to.
  let lastChange: PolicyRate["last_change"] = null;
  for (let i = pts.length - 1; i > 0; i--) {
    if (pts[i][1] !== pts[i - 1][1]) {
      const eff = pts[i][0];
      const bp = r2((pts[i][1] - pts[i - 1][1]) * 100);
      const decision = [...decisions].reverse().find((d) => d <= eff && (Date.parse(eff) - Date.parse(d)) / 86_400_000 <= 10);
      lastChange = { date: decision ?? eff, effective: eff, bp, direction: bp > 0 ? "hike" : "cut" };
      break;
    }
  }
  const covered = [...decisions].reverse().find((d) => d <= asOf);
  const lastDecision: PolicyRate["last_decision"] = covered
    ? { date: covered, direction: lastChange && lastChange.date === covered ? lastChange.direction : "hold" }
    : null;

  const f = assessFreshness({ asOf, lag: s.lag, today, policy: policyCtx(s.source) });
  return {
    ...point(r4(latest[1]), asOf, s.source, s.sourceUrl, f),
    rate_name: s.label && s.label !== "Policy rate (BIS)" ? s.label : rateName,
    ...(future ? { effective_from: future[0] } : {}),
    last_change: lastChange,
    ...(lastChange ? {} : { no_change_since: pts[0][0] }),
    last_decision: lastDecision,
    next_meeting: base.next_meeting,
    history_1y: yearOfChanges(pts),
  };
}

/** Derived value: present only if all inputs are; stale if any input is stale. */
function derived(inputs: (DataPoint | PolicyRate)[], compute: (...v: number[]) => number, asOf: string | null, source: string): DataPoint {
  const na = inputs.find((i) => i.not_applicable);
  if (na) return { ...notApplicable(na.missing_reason!), source };
  const gap = inputs.find((i) => i.value === null);
  if (gap) return missing(`input missing: ${gap.missing_reason}`, source);
  const staleIn = inputs.filter((i) => i.stale);
  const v = r3(compute(...inputs.map((i) => i.value!)));
  return staleIn.length
    ? { value: v, as_of: asOf, source, stale: true, stale_reason: `uses a stale input: ${staleIn.map((i) => i.stale_reason).join("; ")}` }
    : { value: v, as_of: asOf, source, stale: false };
}

const usPolicy = policyField("USD", meetings.get("USD"));
const entries: SnapshotCurrency[] = currencies.map((c) => {
  const m = meetings.get(c.code);
  const { spot, history } = spotField(c);
  const policy = c.code === "USD" ? usPolicy : policyField(c.code, m);
  const cpi = simpleField("cpi_yoy", c.code, r2);
  const t = targets.get(c.code)!;
  const targetPoint: DataPoint =
    t.midpoint === null
      ? missing("No formal numeric inflation target", t.source_url)
      : { value: t.midpoint, as_of: t.checked, source: t.source_url, stale: false };

  // Moves and 1Y history (only from a fresh or still-valid spot series).
  const style = c.quote_style === "base" ? null : (c.quote_style as PairStyle);
  const usable = spot.value !== null && style !== null && history.length > 1;
  const mv = usable ? computeMoves(history, style!) : null;
  const moves = mv
    ? { "1d": mv["1d"] === null ? null : r3(mv["1d"]), "1m": mv["1m"] === null ? null : r3(mv["1m"]), ytd: mv.ytd === null ? null : r3(mv.ytd), from: mv.from }
    : { "1d": null, "1m": null, ytd: null, from: { "1d": null, "1m": null, ytd: null }, missing_reason: c.code === "USD" ? "USD is the base currency" : `no spot history: ${spot.missing_reason ?? "too few observations"}` };
  const yearStart = usable ? addMonths(spot.as_of!, -12) : "";
  const history1y = usable ? history.filter(([d]) => d >= yearStart) : [];
  const historyPrior = usable ? history.filter(([d]) => d < yearStart && d >= addDays(addMonths(yearStart, -1), -10)) : [];

  // Forwards from policy rates.
  let forwards: SnapshotCurrency["forwards"];
  const fBase = { basis: "theoretical" as const, day_count: "ACT/360" as const, pip: c.pip, source: "calc: spot × (1 + i_quote·t)/(1 + i_base·t), policy rates, t = days/360" };
  if (!c.pair) forwards = { ...fBase, as_of: null, stale: false, missing_reason: "USD is the base currency", not_applicable: true, "3m": null, "12m": null };
  else if (policy.not_applicable) forwards = { ...fBase, as_of: null, stale: false, missing_reason: policy.missing_reason, not_applicable: true, "3m": null, "12m": null };
  else if (spot.value === null || policy.value === null || usPolicy.value === null)
    forwards = { ...fBase, as_of: null, stale: false, missing_reason: `input missing: ${[spot, policy, usPolicy].find((x) => x.value === null)!.missing_reason}`, "3m": null, "12m": null };
  else {
    const fw = forwardsForPair(c.pair, spot.value, { USD: usPolicy.value, [c.code]: policy.value }, spot.as_of!, c.pip!);
    const staleIn = [spot, policy, usPolicy].filter((x) => x.stale);
    forwards = {
      ...fBase,
      as_of: spot.as_of,
      stale: staleIn.length > 0,
      ...(staleIn.length ? { stale_reason: `uses a stale input: ${staleIn.map((x) => x.stale_reason).join("; ")}` } : {}),
      "3m": { days: fw["3m"].days, outright: sig6(fw["3m"].outright), points: r3(fw["3m"].points) },
      "12m": { days: fw["12m"].days, outright: sig6(fw["12m"].outright), points: r3(fw["12m"].points) },
    };
  }

  return {
    code: c.code,
    name: c.name,
    region: c.region,
    countries: c.countries,
    pair: c.pair,
    quote_style: c.quote_style,
    ndf: c.ndf,
    ...(c.ndf_note ? { ndf_note: c.ndf_note } : {}),
    central_bank: c.central_bank,
    spot,
    moves_pct: moves,
    history_1y: history1y,
    history_prior: historyPrior,
    year_end_quotes: usable ? yearEndQuotes(c.code, history) : {},
    policy_rate: policy,
    cpi_yoy: cpi,
    inflation_target: { value: t.midpoint, type: t.type, band_low: t.band_low, band_high: t.band_high, index: t.index, source: t.source_url, ...(t.midpoint === null ? { missing_reason: "No formal numeric inflation target" } : {}) },
    inflation_vs_target: derived([cpi, targetPoint], (a, b) => a - b, cpi.as_of, "calc: cpi_yoy − inflation target midpoint"),
    real_rate: derived([policy, cpi], (a, b) => a - b, policy.as_of, `calc: policy_rate − cpi_yoy (CPI as of ${cpi.as_of ?? "n/a"})`),
    carry_vs_usd: derived([policy, usPolicy], (a, b) => a - b, policy.as_of, "calc: policy_rate − US policy_rate"),
    forwards,
    gdp_growth: simpleField("gdp_growth", c.code, r2),
    current_account_pct_gdp: simpleField("current_account_pct_gdp", c.code, r2),
    yield_10y: simpleField("yield_10y", c.code, r3),
  };
});

// ---------------------------------------------------------------------------
// 4. Validate, then write (never overwrite the last good snapshot with a bad one)
// ---------------------------------------------------------------------------
const usedProviders = new Set(FIELDS.flatMap((f) => [...got[f].values()].map((g) => g.provider).filter(Boolean) as string[]));
const snapshot = {
  schema_version: 1 as const,
  generated_at_utc: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
  as_of_date: today,
  base: "USD" as const,
  sources: [...usedProviders].map((id) => ({ id, name: PROVIDERS[id].name, homepage: PROVIDERS[id].homepage, terms: PROVIDERS[id].terms })),
  currencies: entries,
};

const check = Snapshot.safeParse(snapshot);
if (!check.success) {
  console.error("\n✗ Snapshot failed validation, so data/snapshot.json was NOT changed (last good snapshot kept):");
  for (const i of check.error.issues.slice(0, 25)) console.error(`  - ${i.path.join(".")}: ${i.message}`);
  process.exit(1);
}

// Safety brake: a valid snapshot can still be much worse than the last one (e.g. a source outage
// with fallbacks unavailable). Don't publish it unless --force.
const MISSING_FIELDS = ["spot", "policy_rate", "cpi_yoy", "gdp_growth", "current_account_pct_gdp", "yield_10y"] as const;
const countMissing = (s: Snapshot) =>
  s.currencies.reduce((n, c) => n + MISSING_FIELDS.filter((f) => c[f].value === null && !c[f].not_applicable).length, 0);
if (previous && !process.argv.includes("--force")) {
  const before = countMissing(previous);
  const after = countMissing(check.data);
  if (after > before + 8) {
    console.error(`\n✗ This run has ${after} missing values vs ${before} in the last good snapshot, so data/snapshot.json was NOT changed.`);
    console.error("  Likely a source outage. Re-run later, or use --force to write it anyway.");
    printCoverage(check.data, got);
    process.exit(1);
  }
}

// Keep [date, value] pairs on one line so the file stays readable in a diff.
const json = JSON.stringify(check.data, null, 2).replace(/\[\s+"(\d{4}-\d{2}-\d{2})",\s+(-?[\d.e+-]+)\s+\]/g, '["$1", $2]');
const tmp = `${SNAPSHOT_PATH}.tmp`;
writeFileSync(tmp, json + "\n");
renameSync(tmp, SNAPSHOT_PATH);
console.log(`\n✓ Wrote data/snapshot.json (${(json.length / 1024).toFixed(0)} KB, ${entries.length} currencies, validated)`);

printCoverage(check.data, got);
