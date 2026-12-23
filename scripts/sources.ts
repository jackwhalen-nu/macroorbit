/**
 * Which source serves which currency × field, in priority order (first that works wins).
 * This is the one place to change when swapping a data source. See docs/coverage-matrix.md.
 * An empty list means "no free source" and must have an entry in NO_SOURCE explaining why.
 */
import { bis } from "./providers/bis";
import { centralBanks } from "./providers/central-banks";
import { dgbas } from "./providers/dgbas";
import { ecb } from "./providers/ecb";
import { fred } from "./providers/fred";
import { imf } from "./providers/imf";
import { manualPolicy } from "./providers/manual";
import { bcch, bcrp, datosGovCo } from "./providers/national-fx";
import type { DataProvider, Field } from "./providers/types";

export const PROVIDERS: Record<string, DataProvider> = Object.fromEntries(
  [ecb, fred, bis, imf, datosGovCo, bcrp, bcch, dgbas, manualPolicy, centralBanks].map((p) => [p.id, p]),
);

const ECB_SPOT = ["EUR", "JPY", "GBP", "CHF", "CAD", "AUD", "NZD", "SEK", "NOK", "BRL", "MXN", "ZAR", "TRY", "PLN", "HUF", "CZK", "ILS", "CNY", "INR", "IDR", "KRW", "PHP", "THB", "MYR", "SGD"];
const DIRECT_POLICY = ["GBP", "CAD", "AUD", "SEK", "NOK", "CHF", "BRL", "PLN", "MYR"];
const FRED_10Y = ["JPY", "GBP", "CHF", "CAD", "AUD", "NZD", "SEK", "NOK", "MXN", "CLP", "ZAR", "PLN", "HUF", "CZK", "ILS", "KRW"];
const ALL = ["USD", ...ECB_SPOT, "CLP", "COP", "PEN", "TWD"];

function plan(): Record<Field, Record<string, string[]>> {
  const p = { spot: {}, policy_rate: {}, cpi_yoy: {}, gdp_growth: {}, current_account_pct_gdp: {}, yield_10y: {} } as Record<Field, Record<string, string[]>>;
  for (const c of ALL) {
    // Spot: ECB for 25 + national/FRED for the gaps; BIS daily as the universal fallback.
    p.spot[c] =
      c === "USD" ? [] : ECB_SPOT.includes(c) ? ["ecb", "bis"] : c === "COP" ? ["datosgovco", "bis"] : c === "PEN" ? ["bcrp", "bis"] : c === "CLP" ? ["bcch", "bis"] : ["fred", "bis"];
    // Policy: fresh direct feeds first, BIS as base/fallback; TWD hand-maintained; SGD none.
    p.policy_rate[c] =
      c === "USD" ? ["fred", "bis"] : c === "EUR" ? ["ecb", "bis"] : DIRECT_POLICY.includes(c) ? ["cb-direct", "bis"] : c === "TWD" ? ["manual"] : c === "SGD" ? [] : ["bis"];
    p.cpi_yoy[c] = c === "TWD" ? ["dgbas"] : ["bis"];
    p.gdp_growth[c] = ["imf"];
    p.current_account_pct_gdp[c] = ["imf"];
    p.yield_10y[c] = c === "USD" ? ["fred"] : c === "EUR" ? ["ecb"] : FRED_10Y.includes(c) ? ["fred"] : [];
  }
  return p;
}
export const SOURCE_PLAN = plan();

/** Fields that intentionally have no value, with the reason shown in the app. */
export const NOT_APPLICABLE: Partial<Record<Field, Record<string, string>>> = {
  spot: { USD: "USD is the base currency" },
  policy_rate: { SGD: "MAS steers the Singapore dollar through its exchange-rate (S$NEER) band, not an interest rate" },
};

/** Fields with no free source (shown as "No data"). */
export const NO_SOURCE: Partial<Record<Field, string>> = {
  yield_10y: "No free 10-year yield source found for this market (see docs/coverage-matrix.md)",
};

/** Policy-rate names for sources that don't provide one. */
export const RATE_NAMES: Record<string, string> = {
  USD: "Fed funds target range (midpoint)", EUR: "Deposit facility rate", JPY: "Policy rate", GBP: "Bank Rate",
  CHF: "SNB policy rate", CAD: "Target for the overnight rate", AUD: "Cash rate target", NZD: "Official Cash Rate",
  SEK: "Policy rate", NOK: "Policy rate", BRL: "Selic target", MXN: "Target for the overnight interbank rate",
  CLP: "Monetary policy rate (TPM)", COP: "Policy rate", PEN: "Reference rate", ZAR: "Repo rate",
  TRY: "One-week repo rate", PLN: "Reference rate", HUF: "Base rate", CZK: "2-week repo rate", ILS: "Policy rate",
  CNY: "1-year Loan Prime Rate (as reported by the BIS)", INR: "Policy repo rate", IDR: "BI-Rate", KRW: "Base rate",
  TWD: "Discount rate", PHP: "Target reverse repurchase rate", THB: "Policy rate", MYR: "Overnight Policy Rate",
};
