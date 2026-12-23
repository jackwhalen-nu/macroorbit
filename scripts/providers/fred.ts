/**
 * FRED (Federal Reserve Bank of St. Louis), needs FRED_API_KEY (free).
 *  - spot: Fed H.10 noon buying rates (weekly release, so a few days behind). Used for TWD.
 *  - policy_rate (USD): midpoint of the FOMC target range (DFEDTARU / DFEDTARL).
 *  - yield_10y: USD daily (DGS10); others OECD long-term rates, monthly (IRLTLT01xxM156N).
 */
import { addDays } from "../../lib/dates";
import { env } from "../lib/env";
import { getJson } from "../lib/http";
import { emptyResult, failAll, type DataProvider, type FetchContext, type Field, type ProviderResult } from "./types";

const H10: Record<string, { id: string; invert: boolean }> = {
  EUR: { id: "DEXUSEU", invert: true }, GBP: { id: "DEXUSUK", invert: true }, AUD: { id: "DEXUSAL", invert: true },
  NZD: { id: "DEXUSNZ", invert: true }, JPY: { id: "DEXJPUS", invert: false }, CHF: { id: "DEXSZUS", invert: false },
  CAD: { id: "DEXCAUS", invert: false }, SEK: { id: "DEXSDUS", invert: false }, NOK: { id: "DEXNOUS", invert: false },
  BRL: { id: "DEXBZUS", invert: false }, MXN: { id: "DEXMXUS", invert: false }, ZAR: { id: "DEXSFUS", invert: false },
  CNY: { id: "DEXCHUS", invert: false }, INR: { id: "DEXINUS", invert: false }, KRW: { id: "DEXKOUS", invert: false },
  TWD: { id: "DEXTAUS", invert: false }, THB: { id: "DEXTHUS", invert: false }, MYR: { id: "DEXMAUS", invert: false },
  SGD: { id: "DEXSIUS", invert: false },
};
/** OECD long-term (10Y) government bond yields on FRED, monthly. */
const OECD_10Y: Record<string, string> = {
  JPY: "JP", GBP: "GB", CHF: "CH", CAD: "CA", AUD: "AU", NZD: "NZ", SEK: "SE", NOK: "NO", MXN: "MX", CLP: "CL",
  ZAR: "ZA", PLN: "PL", HUF: "HU", CZK: "CZ", ILS: "IL", KRW: "KR",
};

type Obs = { date: string; value: string };

async function observations(id: string, start: string): Promise<[string, number][]> {
  const key = env("FRED_API_KEY");
  if (!key) throw new Error("FRED_API_KEY is not set in .env.local");
  const url = `https://api.stlouisfed.org/fred/series/observations?series_id=${id}&api_key=${key}&file_type=json&observation_start=${start}`;
  const j = await getJson<{ observations: Obs[] }>(url, { cacheKey: `fred:${id}:${start}`, delayMs: 250 });
  return j.observations.filter((o) => o.value !== "." && o.value !== "").map((o) => [o.date, Number(o.value)]);
}

const seriesUrl = (id: string) => `https://fred.stlouisfed.org/series/${id}`;

export const fred: DataProvider = {
  id: "fred",
  name: "FRED, Federal Reserve Bank of St. Louis",
  homepage: "https://fred.stlouisfed.org",
  terms: "Free with an API key; cite FRED and the original source (Federal Reserve Board, OECD).",
  covers: { spot: Object.keys(H10), policy_rate: ["USD"], yield_10y: ["USD", ...Object.keys(OECD_10Y)] },

  async fetch(field: Field, currencies: string[], ctx: FetchContext): Promise<ProviderResult> {
    if (!env("FRED_API_KEY")) return failAll(currencies, "FRED_API_KEY is not set in .env.local");
    const res = emptyResult();
    for (const c of currencies) {
      try {
        if (field === "spot") {
          const h = H10[c];
          const pts = (await observations(h.id, ctx.historyStart)).map(([d, v]) => [d, h.invert ? Number((1 / v).toPrecision(6)) : v] as [string, number]);
          res.series.set(c, { points: pts, source: `Federal Reserve H.10 via FRED (${h.id})`, sourceUrl: seriesUrl(h.id), lag: { kind: "daily", businessDays: 6 } });
        } else if (field === "policy_rate") {
          const up = new Map(await observations("DFEDTARU", "2023-01-01"));
          const lo = await observations("DFEDTARL", "2023-01-01");
          const pts = lo.filter(([d]) => up.has(d)).map(([d, l]) => [d, (l + up.get(d)!) / 2] as [string, number]);
          res.series.set(c, { points: pts, source: "FRED: FOMC target range (DFEDTARU/DFEDTARL), midpoint", sourceUrl: seriesUrl("DFEDTARU"), lag: { kind: "daily", businessDays: 2 }, label: "Fed funds target range (midpoint)" });
        } else if (field === "yield_10y") {
          if (c === "USD") {
            const pts = await observations("DGS10", addDays(ctx.today, -60));
            res.series.set(c, { points: pts, source: "FRED: 10-year Treasury constant maturity (DGS10)", sourceUrl: seriesUrl("DGS10"), lag: { kind: "daily", businessDays: 2 } });
          } else {
            const id = `IRLTLT01${OECD_10Y[c]}M156N`;
            const pts = (await observations(id, addDays(ctx.today, -400))).map(([d, v]) => [d.slice(0, 7), v] as [string, number]);
            res.series.set(c, { points: pts, source: `OECD long-term interest rates via FRED (${id}), monthly average`, sourceUrl: seriesUrl(id), lag: { kind: "monthly", months: 1 } });
          }
        }
      } catch (e) {
        res.errors.set(c, `FRED: ${(e as Error).message}`);
      }
    }
    return res;
  },
};
