/**
 * The forward calculator (SPEC.md §2, Phase 6): the same covered-interest-parity math as the country
 * panel (lib/forwards.ts), but with the spot rate, both interest rates, the date and each side's day
 * count open to change.
 *
 *   F = S × (1 + i_quote × days / basis_quote) / (1 + i_base × days / basis_base)
 */
import { addMonths, daysBetween } from "./dates";
import { DAY_COUNT_BASIS, forwardPoints, splitPair } from "./forwards";
import type { DataPoint, Snapshot } from "./schema";

/** A starting number from the snapshot; null means there is none and the visitor types one. */
export interface CalcInput {
  v: number | null;
  asOf: string | null;
  stale: boolean;
  /** Why there is no number. */
  missing?: string;
}

export interface CalcPair {
  /** The non-USD currency: "BRL". */
  code: string;
  name: string;
  pair: string;
  base: string;
  quote: string;
  pip: number;
  ndf: boolean;
  /** Days are counted from the spot rate's own date, as in the country panel. */
  from: string;
  spot: CalcInput;
  baseRate: CalcInput;
  quoteRate: CalcInput;
}

export function calculatorPairs(snap: Snapshot): CalcPair[] {
  const input = (p: DataPoint): CalcInput => ({ v: p.value, asOf: p.as_of, stale: p.stale, ...(p.value === null && p.missing_reason ? { missing: p.missing_reason } : {}) });
  const usd = snap.currencies.find((c) => c.code === "USD")!;
  return snap.currencies.flatMap((c) => {
    if (!c.pair || c.forwards.pip === null) return [];
    const [base, quote] = splitPair(c.pair);
    const [own, us] = [input(c.policy_rate), input(usd.policy_rate)];
    return [{ code: c.code, name: c.name, pair: c.pair, base, quote, pip: c.forwards.pip, ndf: c.ndf, from: c.spot.as_of ?? snap.as_of_date, spot: input(c.spot), baseRate: base === "USD" ? us : own, quoteRate: quote === "USD" ? us : own }];
  });
}

export type Basis = 360 | 365;
export const BASES: Basis[] = [360, 365];
export const DEFAULT_BASIS = DAY_COUNT_BASIS as Basis;

export interface ForwardInputs {
  spot: number;
  basePct: number;
  quotePct: number;
  days: number;
  pip: number;
  baseBasis?: Basis;
  quoteBasis?: Basis;
}

export interface ForwardResult {
  outright: number;
  points: number;
  /** How far the forward is from spot, in %. */
  premiumPct: number;
  /** The same gap as a yearly rate (× 360 ÷ days). */
  annualPct: number;
}

export function calcForward(x: ForwardInputs): ForwardResult {
  const grow = (pct: number, basis: Basis) => 1 + ((pct / 100) * x.days) / basis;
  const outright = (x.spot * grow(x.quotePct, x.quoteBasis ?? DEFAULT_BASIS)) / grow(x.basePct, x.baseBasis ?? DEFAULT_BASIS);
  const premiumPct = (outright / x.spot - 1) * 100;
  return { outright, points: forwardPoints(x.spot, outright, x.pip), premiumPct, annualPct: x.days ? (premiumPct * 360) / x.days : 0 };
}

export const CALC_TENORS = [1, 3, 6, 9, 12] as const;
/** Simple interest only holds up to a year; longer forwards need compounding. */
export const MAX_MONTHS = 12;
export const tenorDate = (from: string, months: number) => addMonths(from, months);
/** Days from the start date, or null if the date is unusable: not a date, not later, or over a year out. */
export function daysTo(from: string, date: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return null;
  const d = daysBetween(from, date);
  return d >= 1 && date <= addMonths(from, MAX_MONTHS) ? d : null;
}

/**
 * Reads what someone typed: "18,425.7", "-0.5", "−0.5" or "4.25%". Commas count only as thousands
 * separators, so "5,65" is rejected rather than read as 565.
 */
export function parseNumber(s: string): number | null {
  const t = s.trim().replace(/\u2212/g, "-").replace(/\s*%$/, "");
  if (!/^[+-]?(\d{1,3}(,\d{3})+|\d+)?(\.\d*)?$/.test(t) || !/\d/.test(t)) return null;
  const v = Number(t.replace(/,/g, ""));
  return Number.isFinite(v) ? v : null;
}

export const RATE_LIMITS = { min: -10, max: 200 } as const;
export const parseSpot = (s: string) => {
  const v = parseNumber(s);
  return v !== null && v > 0 ? v : null;
};
export const parseRate = (s: string) => {
  const v = parseNumber(s);
  return v !== null && v >= RATE_LIMITS.min && v <= RATE_LIMITS.max ? v : null;
};

/** Plain text for an input box: up to 6 significant digits below 100,000, no trailing zeros. */
export const plain = (v: number) => String(Number(v.toPrecision(v >= 100_000 ? 8 : 6)));
