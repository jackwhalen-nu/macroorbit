/**
 * The DataProvider interface. Each data source (ECB, FRED, BIS, …) implements it, and
 * scripts/sources.ts decides which provider serves which currency × field, in priority order.
 * Swapping a source = changing one line in sources.ts (and adding a provider if it's new).
 */
import type { Lag } from "../../lib/staleness";

export const FIELDS = ["spot", "policy_rate", "cpi_yoy", "gdp_growth", "current_account_pct_gdp", "yield_10y"] as const;
export type Field = (typeof FIELDS)[number];

/** One time series for one currency, as returned by a provider. */
export interface Series {
  /** Ascending [date, value]. Dates are "YYYY-MM-DD", "YYYY-MM" (monthly) or "YYYY" (annual). */
  points: [string, number][];
  /** Human-readable source label, e.g. "ECB euro reference rates". */
  source: string;
  /** Link a reader can follow to check the number. */
  sourceUrl: string;
  /** How late this source normally is (drives the staleness rules). */
  lag: Lag;
  /** For spot: values are units of the currency per 1 USD. Optional free-text note. */
  note?: string;
  /** For policy rates: the name of the rate (e.g. "Deposit facility rate"). */
  label?: string;
  /** Endpoint only gives the current level (no history), as of this date. */
  currentOnly?: boolean;
}

export interface FetchContext {
  today: string;
  /** First date of history to request (about 1 year + 2 weeks back, for 1Y sparklines and YTD). */
  historyStart: string;
  log: (msg: string) => void;
}

export interface ProviderResult {
  series: Map<string, Series>;
  /** Per-currency reasons when a currency could not be served. */
  errors: Map<string, string>;
}

export interface DataProvider {
  id: string;
  name: string;
  homepage: string;
  /** Short terms-of-use note, shown in the README and the snapshot's source list. */
  terms: string;
  /** Currencies this provider can serve, per field. */
  covers: Partial<Record<Field, readonly string[]>>;
  fetch(field: Field, currencies: string[], ctx: FetchContext): Promise<ProviderResult>;
}

export const emptyResult = (): ProviderResult => ({ series: new Map(), errors: new Map() });

/** Helper: mark every requested currency as failed with the same reason. */
export function failAll(currencies: string[], reason: string): ProviderResult {
  const r = emptyResult();
  for (const c of currencies) r.errors.set(c, reason);
  return r;
}

/** ISO-2 area codes used by BIS (XM = euro area). */
export const BIS_AREA: Record<string, string> = {
  USD: "US", EUR: "XM", JPY: "JP", GBP: "GB", CHF: "CH", CAD: "CA", AUD: "AU", NZD: "NZ", SEK: "SE", NOK: "NO",
  BRL: "BR", MXN: "MX", CLP: "CL", COP: "CO", PEN: "PE", ZAR: "ZA", TRY: "TR", PLN: "PL", HUF: "HU", CZK: "CZ",
  ILS: "IL", CNY: "CN", INR: "IN", IDR: "ID", KRW: "KR", TWD: "TW", PHP: "PH", THB: "TH", MYR: "MY", SGD: "SG",
};

/** ISO-3 country codes used by the IMF (EURO = euro area). */
export const IMF_AREA: Record<string, string> = {
  USD: "USA", EUR: "EURO", JPY: "JPN", GBP: "GBR", CHF: "CHE", CAD: "CAN", AUD: "AUS", NZD: "NZL", SEK: "SWE",
  NOK: "NOR", BRL: "BRA", MXN: "MEX", CLP: "CHL", COP: "COL", PEN: "PER", ZAR: "ZAF", TRY: "TUR", PLN: "POL",
  HUF: "HUN", CZK: "CZE", ILS: "ISR", CNY: "CHN", INR: "IND", IDR: "IDN", KRW: "KOR", TWD: "TWN", PHP: "PHL",
  THB: "THA", MYR: "MYS", SGD: "SGP",
};
