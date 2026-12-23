/**
 * Currency moves vs USD with MacroOrbit's fixed sign convention (SPEC.md §4):
 *   positive = the currency STRENGTHENED against USD.
 * For USD/XXX pairs (USD/BRL, USD/JPY…) a rising quote means XXX weakened → negative move.
 * For XXX/USD pairs (EUR/USD, GBP/USD…) a rising quote means XXX strengthened → positive move.
 */
import { addMonths } from "./dates";

export type PairStyle = "USD/XXX" | "XXX/USD";

/**
 * % change in the USD value of one unit of the currency between two quotes.
 * USD/XXX: value of 1 XXX = 1/quote, so move = then/now − 1.
 * XXX/USD: value of 1 XXX = quote,   so move = now/then − 1.
 */
export function currencyMovePct(quoteNow: number, quoteThen: number, style: PairStyle): number {
  if (!(quoteNow > 0) || !(quoteThen > 0)) throw new Error("quotes must be positive numbers");
  const ratio = style === "USD/XXX" ? quoteThen / quoteNow : quoteNow / quoteThen;
  return (ratio - 1) * 100;
}

/** Convert "units of XXX per 1 USD" into the pair as quoted. */
export function pairQuoteFromXxxPerUsd(xxxPerUsd: number, style: PairStyle): number {
  return style === "USD/XXX" ? xxxPerUsd : 1 / xxxPerUsd;
}

export type History = [date: string, quote: number][];

export interface Moves {
  "1d": number | null;
  "1m": number | null;
  ytd: number | null;
  /** The dates each move is measured from (so the panel can say "since …"). */
  from: { "1d": string | null; "1m": string | null; ytd: string | null };
}

/** Last observation on or before `date` (history must be sorted ascending). */
export function lastOnOrBefore(history: History, date: string): [string, number] | null {
  let found: [string, number] | null = null;
  for (const p of history) {
    if (p[0] <= date) found = p;
    else break;
  }
  return found;
}

/**
 * 1D: latest vs the previous observation.
 * 1M: latest vs the last observation on or before (latest date − 1 calendar month).
 * YTD: latest vs the last observation of the previous calendar year.
 */
export function computeMoves(history: History, style: PairStyle): Moves {
  const empty: Moves = { "1d": null, "1m": null, ytd: null, from: { "1d": null, "1m": null, ytd: null } };
  if (history.length < 2) return empty;
  const [lastDate, last] = history[history.length - 1];
  const prev = history[history.length - 2];
  const m1 = lastOnOrBefore(history, addMonths(lastDate, -1));
  const ytd = lastOnOrBefore(history, `${Number(lastDate.slice(0, 4)) - 1}-12-31`);
  const mv = (p: [string, number] | null) => (p ? currencyMovePct(last, p[1], style) : null);
  return {
    "1d": mv(prev),
    "1m": mv(m1),
    ytd: mv(ytd),
    from: { "1d": prev[0], "1m": m1?.[0] ?? null, ytd: ytd?.[0] ?? null },
  };
}
