/**
 * The comparison page (SPEC.md §2, Phase 6): two currencies side by side. Every figure in the table
 * is the country panel's own (lib/panel.ts). What is new here is the rate between the two currencies,
 * its theoretical forward, and how each has moved against the dollar since the same day.
 *
 * Everything reads "1 A = x B". With USD as the link between them, x is the dollar value of 1 A
 * divided by the dollar value of 1 B.
 */
import { addMonths } from "./dates";
import { fmtSigned, fmtSpot } from "./format";
import { type Tenor, TENORS, splitPair, tenorDays, theoreticalForward, yearFraction } from "./forwards";
import { type GCurrency, type GField, expandCompact } from "./globe-data";
import { type History, lastOnOrBefore } from "./moves";
import { type PanelRow, buildPanel } from "./panel";

/** Dollars per unit of the currency, from the pair as quoted (USD/BRL or EUR/USD). */
export const usdValue = (pair: string | null, quote: number): number => (pair === null ? 1 : splitPair(pair)[0] === "USD" ? 1 / quote : quote);

const older = (x: string | null, y: string | null) => (x === null ? y : y === null ? x : x < y ? x : y);

export interface CrossForward {
  days: number;
  rate: number;
  /** How far the forward is from the spot rate, in %. */
  gapPct: number;
}

export interface Cross {
  /** Units of B per 1 A. */
  rate: number;
  asOf: string;
  stale: boolean;
  forwards: Record<Tenor, CrossForward> | null;
  /** The forwards also use both policy rates. */
  forwardsStale: boolean;
}

export function crossRate(a: GCurrency, b: GCurrency): Cross | null {
  const value = (c: GCurrency) => (c.pair === null ? 1 : c.spot.v === null ? null : usdValue(c.pair, c.spot.v));
  const [va, vb] = [value(a), value(b)];
  const asOf = older(a.spot.asOf, b.spot.asOf);
  if (va === null || vb === null || asOf === null) return null;
  const rate = va / vb;
  const stale = !!(a.spot.stale || b.spot.stale);
  const [ia, ib] = [a.policy.v, b.policy.v];
  let forwards: Cross["forwards"] = null;
  if (ia !== null && ib !== null) {
    const at = (months: number): CrossForward => {
      const days = tenorDays(asOf, months);
      const f = theoreticalForward(rate, ia, ib, yearFraction(days)); // A is the base, B the quote
      return { days, rate: f, gapPct: (f / rate - 1) * 100 };
    };
    forwards = { "3m": at(TENORS["3m"]), "12m": at(TENORS["12m"]) };
  }
  return { rate, asOf, stale, forwards, forwardsStale: stale || !!(a.policy.stale || b.policy.stale) };
}

/** Small rates read better per 100 or 1,000 units: "1,000 KRW = 0.7470 USD", not "1 KRW = 0.0007 USD". */
export const crossUnit = (rate: number): number => [1, 100, 1_000, 10_000, 100_000].find((u) => rate * u >= 0.1) ?? 1_000_000;

export interface Track {
  code: string;
  /** % change in the currency's dollar value since the first date; positive = stronger. */
  points: [date: string, pct: number][];
}

export interface Performance {
  start: string;
  end: string;
  /** One line per currency; none for USD, which is what the others are measured in. */
  tracks: Track[];
  /** How far A has moved against B between the two dates, in %. */
  aVsB: number;
}

/** Both currencies against the dollar, from the first to the last day that both have. */
export function performance(a: GCurrency, b: GCurrency): Performance | null {
  const own = [a, b].filter((c) => c.pair !== null).map((c) => ({ c, h: expandCompact(c.history) as History }));
  if (!own.length || own.some((x) => x.h.length < 2)) return null;
  const start = own.map((x) => x.h[0][0]).sort().at(-1)!;
  const end = own.map((x) => x.h.at(-1)![0]).sort()[0];
  if (start >= end) return null;
  const tracks = own.map(({ c, h }) => {
    const first = usdValue(c.pair, lastOnOrBefore(h, start)![1]);
    const pct = (q: number) => (usdValue(c.pair, q) / first - 1) * 100;
    return { code: c.code, points: [[start, 0], ...h.filter(([d]) => d > start && d <= end).map(([d, q]) => [d, pct(q)])] as Track["points"] };
  });
  const growth = (c: GCurrency) => 1 + (tracks.find((t) => t.code === c.code)?.points.at(-1)![1] ?? 0) / 100;
  return { start, end, tracks, aVsB: (growth(a) / growth(b) - 1) * 100 };
}

export interface Cell {
  value: string;
  sub?: string;
  /** Period or date of the number. */
  asOf?: string | null;
  stale?: boolean;
  missing?: boolean;
  /** Words or a date rather than a figure. */
  words?: boolean;
}

export interface CompareRow {
  label: string;
  note?: string;
  a: Cell;
  b: Cell;
  /** A minus B, or null where a difference means nothing. */
  gap: string | null;
}

export interface CompareSection {
  title: string;
  rows: CompareRow[];
}

const cell = (r: PanelRow, over: Partial<Cell> = {}): Cell => ({ value: r.value, asOf: r.asOf, ...(r.stale ? { stale: true } : {}), ...(r.missing ? { missing: true } : {}), ...over });
/** "Hike +25 bp · Dec 17, 2026" → "Hike", with "+25 bp, Dec 17, 2026" underneath. */
const decision = (r: PanelRow): Cell => {
  const [what, when] = r.value.split(" · ");
  if (!when) return cell(r, { words: true, sub: r.missing ? undefined : r.sub });
  const [, move, size] = what.match(/^(\w+) (.+)$/) ?? [null, what, null];
  return cell(r, { words: true, value: move!, sub: `${size ? `${size}, ` : ""}${when}${r.label === "Last change" ? " (last change)" : ""}` });
};

export function compareTable(a: GCurrency, b: GCurrency, today: string): CompareSection[] {
  const [pa, pb] = [a, b].map((c) => buildPanel(c, { place: c.name, today }));
  type Panel = typeof pa;
  const gap = (x: GField, y: GField, digits: number) => (x.v === null || y.v === null ? null : fmtSigned(x.v - y.v, digits, " pp"));
  const row = (label: string, get: (p: Panel) => Cell, g: string | null = null, note?: string): CompareRow => ({ label, a: get(pa), b: get(pb), gap: g, ...(note ? { note } : {}) });
  const macro = (name: string) => (p: Panel) => cell(p.macro.find((r) => r.label === name)!);
  const target = (c: GCurrency): Cell => (c.target.v === null ? { value: "None", missing: true } : { value: `${c.target.v}%`, ...(c.target.low !== null && c.target.high !== null ? { sub: `${c.target.low}–${c.target.high}%` } : {}) });
  const vsTarget = (c: GCurrency, p: Panel): Cell => (c.target.v === null ? { value: "n/a", missing: true } : macro("Inflation vs target")(p));
  const move = (i: number) => (p: Panel) => cell(p.spot.moves[i]);
  return [
    {
      title: "Interest rates",
      rows: [
        row("Policy rate", (p) => cell(p.rates[1]), gap(a.policy, b.policy, 2)),
        row("Real policy rate", macro("Real policy rate"), gap(a.realRate, b.realRate, 2), "policy rate minus inflation"),
        row("10-year yield", macro("10-year yield"), gap(a.yield10y, b.yield10y, 2)),
        row("Last decision", (p) => decision(p.rates[2])),
        row("Next meeting", (p) => cell(p.rates[3], { words: true, sub: p.rates[3].missing ? undefined : p.rates[3].sub })),
      ],
    },
    {
      title: "Inflation",
      rows: [
        row("Inflation (CPI)", macro("CPI year-over-year"), gap(a.cpi, b.cpi, 2), "over the past year"),
        { label: "Central bank’s target", a: target(a), b: target(b), gap: null },
        { label: "Inflation vs target", a: vsTarget(a, pa), b: vsTarget(b, pb), gap: gap(a.inflationGap, b.inflationGap, 2) },
      ],
    },
    {
      title: "Economy",
      rows: [
        row("GDP growth", macro("GDP growth"), gap(a.gdp, b.gdp, 1)),
        row("Current account", (p) => { const c = macro("Current account")(p); return { ...c, value: c.value.replace(" of GDP", "") }; }, gap(a.currentAccount, b.currentAccount, 1), "% of GDP"),
      ],
    },
    {
      title: "Against the US dollar",
      rows: [
        row("Spot rate", (p) => cell(p.spot.level, { sub: p.spot.pairLabel ?? undefined })),
        row("1 day", move(0), null, "+ means the currency rose"),
        row("1 month", move(1)),
        row("This year", move(2)),
      ],
    },
  ];
}

export interface Takeaway {
  title: string;
  text: string;
}

const pct = (v: number, digits = 2) => `${v < 0 ? "\u2212" : ""}${Math.abs(v).toFixed(digits)}%`;
const moved = (v: number) => (Math.abs(v) < 0.05 ? "is little changed" : `has ${v > 0 ? "gained" : "lost"} ${Math.abs(v).toFixed(1)}%`);
/** "13.75%", or "2.125%" when the third decimal matters, as in the country panel. */
const rateText = (v: number) => pct(v, Math.round(v * 1000) % 10 ? 3 : 2);

/** Plain statements of fact from the numbers. Nothing here says what to buy or sell. */
export function takeaways(a: GCurrency, b: GCurrency, cross: Cross | null, perf: Performance | null): Takeaway[] {
  const out: Takeaway[] = [];
  const [ia, ib] = [a.policy.v, b.policy.v];
  if (ia !== null && ib !== null) {
    const [hi, lo] = ia >= ib ? [a, b] : [b, a];
    const diff = Math.abs(ia - ib);
    out.push({
      title: "Rate gap",
      text: diff < 0.005 ? `Both policy rates are ${rateText(ia)}, so neither currency pays more than the other.` : `${hi.code} pays more: a ${rateText(hi.policy.v!)} policy rate against ${rateText(lo.policy.v!)} for ${lo.code}, a gap of ${diff.toFixed(2)} percentage points.`,
    });
    if (a.realRate.v !== null && b.realRate.v !== null) {
      const [rh, rl] = a.realRate.v >= b.realRate.v ? [a, b] : [b, a];
      out.push({ title: "After inflation", text: `${rh.code}’s real rate is ${pct(rh.realRate.v!)}, against ${pct(rl.realRate.v!)} for ${rl.code}.${diff >= 0.005 && rh.code !== hi.code ? ` So ${hi.code} pays more, but ${rh.code} pays more once inflation is taken off.` : ""}` });
    }
    const f = cross?.forwards?.["12m"];
    if (cross && f && diff >= 0.005) {
      // Say it from the higher-rate side: how far that currency can fall before the extra interest is gone.
      const flip = hi.code !== a.code;
      const [now, then] = flip ? [1 / cross.rate, 1 / f.rate] : [cross.rate, f.rate];
      const unit = crossUnit(now);
      out.push({
        title: "Break-even",
        text: `Borrow ${lo.code} and hold ${hi.code} for 12 months, and the extra interest is gone if ${unit.toLocaleString("en-US")} ${hi.code} falls from ${fmtSpot(now * unit)} to ${fmtSpot(then * unit)} ${lo.code} (${pct((then / now - 1) * 100, 1)}), before costs. That is also the theoretical 12-month forward.`,
      });
    }
  } else {
    const none = ia === null ? a : b;
    out.push({ title: "Rate gap", text: `${none.code} has no policy rate to compare${none.policy.missing ? ` (${none.policy.missing})` : ""}, so there is no rate gap or forward here.` });
  }
  if (perf) {
    const last = (code: string) => perf.tracks.find((t) => t.code === code)?.points.at(-1)![1];
    const [xa, xb] = [last(a.code), last(b.code)];
    const text =
      xa !== undefined && xb !== undefined
        ? `${a.code} ${moved(xa)} against the dollar and ${b.code} ${moved(xb)}. That means ${a.code} ${moved(perf.aVsB)} against ${b.code}.`
        : `${xa !== undefined ? a.code : b.code} ${moved((xa ?? xb)!)} against the dollar.`;
    out.push({ title: "Past year", text });
  }
  return out;
}

/** The first other currency of the same region: a sensible opponent when only one is named. */
export function peerOf(code: string, currencies: Pick<GCurrency, "code" | "region">[]): string {
  const region = currencies.find((c) => c.code === code)?.region;
  return (currencies.find((c) => c.region === region && c.code !== code) ?? currencies.find((c) => c.code !== code)!).code;
}

export const DEFAULT_PAIR = ["BRL", "MXN"] as const;

/** The two currencies in a web address such as /compare?a=BRL&b=MXN. */
export function readPair(a: string | null, b: string | null, currencies: Pick<GCurrency, "code" | "region">[]): [string, string] {
  const known = (x: string | null) => currencies.find((c) => c.code === x?.trim().toUpperCase())?.code ?? null;
  const [ka, kb] = [known(a), known(b)];
  if (ka && kb && ka !== kb) return [ka, kb];
  if (ka) return [ka, peerOf(ka, currencies)];
  if (kb) return [peerOf(kb, currencies), kb];
  return [...DEFAULT_PAIR];
}

/** Month labels for the chart: the start, then every three months. */
export const quarterTicks = (start: string, end: string): string[] => [0, 3, 6, 9, 12].map((m) => addMonths(start, m)).filter((d) => d <= end);
