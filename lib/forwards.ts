/**
 * Theoretical outright forwards from policy rates (covered interest parity), SPEC.md §5.
 *
 * For a pair quoted BASE/QUOTE (e.g. USD/BRL: base USD, quote BRL; EUR/USD: base EUR, quote USD):
 *
 *   F = S × (1 + i_quote × t) / (1 + i_base × t),   t = days / 360
 *
 * Day count: ACT/360 money-market convention for EVERY currency in v1. (Some markets, e.g. GBP,
 * AUD, NZD and several EMs, use ACT/365; switching would move the numbers slightly.)
 *
 * Forward points = (F − S) ÷ pip, where the pip is the unit the interbank market QUOTES forward
 * points in for that pair (data/static/currencies.json "pip"): 0.0001 for most pairs, 0.01 for
 * JPY, HUF and INR (paise), whole units for KRW, IDR, CLP and COP. So USD/IDR shows about +86
 * points (rupiah), as a desk would quote it, not +860,000.
 *
 * These are "theoretical, from policy rates": real forwards trade off market rates and can differ
 * (cross-currency basis, onshore vs offshore for NDF currencies).
 */
import { addMonths, daysBetween } from "./dates";

export const DAY_COUNT_BASIS = 360;
export const TENORS = { "3m": 3, "12m": 12 } as const;
export type Tenor = keyof typeof TENORS;

export const yearFraction = (days: number, basis = DAY_COUNT_BASIS): number => days / basis;

/** Rates in percent (e.g. 4.125 for 4.125%). */
export function theoreticalForward(spot: number, basePct: number, quotePct: number, t: number): number {
  return (spot * (1 + (quotePct / 100) * t)) / (1 + (basePct / 100) * t);
}

export function splitPair(pair: string): [base: string, quote: string] {
  const m = pair.match(/^([A-Z]{3})\/([A-Z]{3})$/);
  if (!m) throw new Error(`bad pair ${pair}`);
  return [m[1], m[2]];
}

/** Points per unit of the quote currency, e.g. pip 0.0001 → 10,000. */
export const pipMultiplier = (pip: number): number => Math.round(1 / pip);

export function forwardPoints(spot: number, forward: number, pip: number): number {
  if (!(pip > 0)) throw new Error("pip must be a positive number");
  return (forward - spot) * pipMultiplier(pip);
}

/** Actual calendar days from asOf to the same date `months` later. */
export const tenorDays = (asOf: string, months: number): number => daysBetween(asOf, addMonths(asOf, months));

export interface ForwardQuote {
  days: number;
  outright: number;
  points: number;
}

/**
 * Both tenors for one pair. `ratesPct` maps currency code → policy rate in percent and must
 * contain both legs of the pair.
 */
export function forwardsForPair(
  pair: string,
  spot: number,
  ratesPct: Record<string, number>,
  asOf: string,
  pip: number,
): Record<Tenor, ForwardQuote> {
  const [base, quote] = splitPair(pair);
  const iBase = ratesPct[base];
  const iQuote = ratesPct[quote];
  if (iBase === undefined || iQuote === undefined) throw new Error(`missing rate for ${pair}`);
  const out = {} as Record<Tenor, ForwardQuote>;
  for (const [tenor, months] of Object.entries(TENORS) as [Tenor, number][]) {
    const days = tenorDays(asOf, months);
    const outright = theoreticalForward(spot, iBase, iQuote, yearFraction(days));
    out[tenor] = { days, outright, points: forwardPoints(spot, outright, pip) };
  }
  return out;
}
