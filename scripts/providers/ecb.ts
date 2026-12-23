/**
 * European Central Bank data API (data-api.ecb.europa.eu), no key.
 *  - spot: euro reference rates (published ~16:00 CET on TARGET days), converted to per-USD
 *    crosses: XXX per USD = (XXX per EUR) / (USD per EUR).
 *  - policy_rate (EUR): deposit facility rate.
 *  - yield_10y (EUR): euro area 10Y government bond spot rate (all issuers), daily.
 */
import { getText, parseCsv } from "../lib/http";
import { emptyResult, failAll, type DataProvider, type FetchContext, type Field, type ProviderResult } from "./types";

const BASE = "https://data-api.ecb.europa.eu/service/data";
const ECB_FX = ["EUR", "JPY", "GBP", "CHF", "CAD", "AUD", "NZD", "SEK", "NOK", "BRL", "MXN", "ZAR", "TRY", "PLN", "HUF", "CZK", "ILS", "CNY", "INR", "IDR", "KRW", "PHP", "THB", "MYR", "SGD"] as const;

/** Round to n significant digits (crosses of 4–5 digit ECB rates don't deserve 15 decimals). */
export const sig = (x: number, n = 6): number => Number(x.toPrecision(n));

/** Pure conversion, exported for tests: EUR-based rows → per-USD series per currency. */
export function ecbToUsdCrosses(rows: { CURRENCY: string; TIME_PERIOD: string; OBS_VALUE: string }[], wanted: string[]) {
  const byDate = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const v = Number(r.OBS_VALUE);
    if (!r.OBS_VALUE || !Number.isFinite(v)) continue;
    if (!byDate.has(r.TIME_PERIOD)) byDate.set(r.TIME_PERIOD, new Map());
    byDate.get(r.TIME_PERIOD)!.set(r.CURRENCY, v);
  }
  const out = new Map<string, [string, number][]>(wanted.map((c) => [c, []]));
  for (const date of [...byDate.keys()].sort()) {
    const day = byDate.get(date)!;
    const usd = day.get("USD"); // USD per 1 EUR
    if (!usd) continue;
    for (const c of wanted) {
      if (c === "EUR") out.get(c)!.push([date, sig(1 / usd)]); // EUR per 1 USD
      else if (day.has(c)) out.get(c)!.push([date, sig(day.get(c)! / usd)]);
    }
  }
  return out;
}

async function fetchCsv(path: string) {
  const { text } = await getText(`${BASE}/${path}`, { accept: "text/csv" });
  return parseCsv(text);
}

export const ecb: DataProvider = {
  id: "ecb",
  name: "European Central Bank",
  homepage: "https://data.ecb.europa.eu",
  terms: "Free reuse with attribution to the ECB.",
  covers: { spot: ECB_FX, policy_rate: ["EUR"], yield_10y: ["EUR"] },

  async fetch(field: Field, currencies: string[], ctx: FetchContext): Promise<ProviderResult> {
    const res = emptyResult();
    try {
      if (field === "spot") {
        const codes = [...new Set(["USD", ...currencies.filter((c) => c !== "EUR")])].join("+");
        const rows = await fetchCsv(`EXR/D.${codes}.EUR.SP00.A?startPeriod=${ctx.historyStart}&format=csvdata`);
        const crosses = ecbToUsdCrosses(rows as never, currencies);
        for (const c of currencies) {
          const pts = crosses.get(c) ?? [];
          if (pts.length) {
            res.series.set(c, {
              points: pts,
              source: "ECB euro reference rates (cross via EUR/USD)",
              sourceUrl: "https://data.ecb.europa.eu/data/datasets/EXR",
              lag: { kind: "daily", businessDays: 1 },
            });
          } else res.errors.set(c, "no ECB reference rate in the requested window");
        }
      } else if (field === "policy_rate") {
        const rows = await fetchCsv(`FM/D.U2.EUR.4F.KR.DFR.LEV?startPeriod=2023-01-01&format=csvdata`);
        const pts = rows.filter((r) => r.OBS_VALUE).map((r) => [r.TIME_PERIOD, Number(r.OBS_VALUE)] as [string, number]);
        res.series.set("EUR", {
          points: pts,
          source: "ECB data portal (deposit facility rate)",
          sourceUrl: "https://data.ecb.europa.eu/data/datasets/FM/FM.D.U2.EUR.4F.KR.DFR.LEV",
          lag: { kind: "daily", businessDays: 2 },
          label: "Deposit facility rate",
        });
      } else if (field === "yield_10y") {
        // lastNObservations is much faster on this endpoint than a startPeriod query.
        const rows = await fetchCsv(`YC/B.U2.EUR.4F.G_N_C.SV_C_YM.SR_10Y?lastNObservations=30&format=csvdata`);
        const pts = rows.filter((r) => r.OBS_VALUE).map((r) => [r.TIME_PERIOD, Number(Number(r.OBS_VALUE).toFixed(4))] as [string, number]);
        res.series.set("EUR", {
          points: pts,
          source: "ECB euro area yield curve, 10Y spot rate (all euro area government bonds)",
          sourceUrl: "https://data.ecb.europa.eu/data/datasets/YC/YC.B.U2.EUR.4F.G_N_C.SV_C_YM.SR_10Y",
          lag: { kind: "daily", businessDays: 2 },
        });
      }
    } catch (e) {
      return failAll(currencies, `ECB: ${(e as Error).message}`);
    }
    return res;
  },
};
