/**
 * IMF DataMapper API (World Economic Outlook), no key. Annual.
 *  - gdp_growth: real GDP growth, % (NGDP_RPCH)
 *  - current_account_pct_gdp: current account balance, % of GDP (BCA_NGDPD)
 * We use the latest FULL year (current year − 1). WEO values for recent years can be IMF estimates.
 */
import { getJson } from "../lib/http";
import { IMF_AREA, emptyResult, failAll, type DataProvider, type FetchContext, type Field, type ProviderResult } from "./types";

const INDICATOR: Partial<Record<Field, string>> = { gdp_growth: "NGDP_RPCH", current_account_pct_gdp: "BCA_NGDPD" };
const ALL = Object.keys(IMF_AREA);

export const imf: DataProvider = {
  id: "imf",
  name: "International Monetary Fund (World Economic Outlook)",
  homepage: "https://www.imf.org/external/datamapper",
  terms: "Free reuse with attribution to the IMF.",
  covers: { gdp_growth: ALL, current_account_pct_gdp: ALL },

  async fetch(field: Field, currencies: string[], ctx: FetchContext): Promise<ProviderResult> {
    const ind = INDICATOR[field];
    if (!ind) return failAll(currencies, `IMF: field ${field} not supported`);
    const year = Number(ctx.today.slice(0, 4)) - 1;
    const periods = [year - 2, year - 1, year].join(",");
    let values: Record<string, Record<string, number>>;
    try {
      const j = await getJson<{ values?: Record<string, Record<string, Record<string, number>>> }>(
        `https://www.imf.org/external/datamapper/api/v1/${ind}?periods=${periods}`,
        { delayMs: 1500 },
      );
      values = j.values?.[ind] ?? {};
    } catch (e) {
      return failAll(currencies, `IMF: ${(e as Error).message}`);
    }
    const res = emptyResult();
    for (const c of currencies) {
      const row = values[IMF_AREA[c]];
      const pts = Object.entries(row ?? {})
        .filter(([y, v]) => Number(y) <= year && Number.isFinite(v))
        .map(([y, v]) => [y, Number(Number(v).toFixed(2))] as [string, number])
        .sort((a, b) => (a[0] < b[0] ? -1 : 1));
      if (!pts.length) res.errors.set(c, `IMF: no ${ind} value up to ${year}`);
      else
        res.series.set(c, {
          points: pts,
          source: `IMF World Economic Outlook (${ind}); recent years may be IMF estimates`,
          sourceUrl: `https://www.imf.org/external/datamapper/${ind}@WEO/${IMF_AREA[c]}`,
          lag: { kind: "annual" },
        });
    }
    return res;
  },
};
