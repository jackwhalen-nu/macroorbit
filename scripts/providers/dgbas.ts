/**
 * Taiwan CPI from the Directorate-General of Budget, Accounting and Statistics (DGBAS), via the
 * official open-data catalogue (data.gov.tw dataset 6019, "消費者物價基本分類指數"), no key.
 * The catalogue entry is resolved on every run because the XML file's URL changes when DGBAS
 * re-uploads it. We read the headline index ("總指數") year-on-year change ("年增率(%)").
 */
import { getJson, getText } from "../lib/http";
import { emptyResult, failAll, type DataProvider, type FetchContext, type Field, type ProviderResult } from "./types";

export function parseDgbasCpiYoy(xml: string): [string, number][] {
  const pts: [string, number][] = [];
  const re = /<Obs>\s*<Item>總指數[^<]*<\/Item>\s*<TIME_PERIOD>(\d{4})M(\d{2})<\/TIME_PERIOD>\s*<FREQ>M<\/FREQ>\s*<TYPE>年增率\(%\)<\/TYPE>\s*<Item_VALUE>([^<]*)<\/Item_VALUE>/g;
  for (const m of xml.matchAll(re)) {
    const v = Number(m[3]);
    if (m[3].trim() !== "" && Number.isFinite(v)) pts.push([`${m[1]}-${m[2]}`, v]);
  }
  return pts;
}

export const dgbas: DataProvider = {
  id: "dgbas",
  name: "DGBAS (Taiwan) via data.gov.tw",
  homepage: "https://data.gov.tw/en/datasets/6019",
  terms: "Taiwan Open Government Data License; cite DGBAS.",
  covers: { cpi_yoy: ["TWD"] },
  async fetch(_field: Field, currencies: string[], ctx: FetchContext): Promise<ProviderResult> {
    try {
      const meta = await getJson<{ result?: { distribution?: { resourceDownloadUrl?: string; resourceFormat?: string }[] } }>(
        "https://data.gov.tw/api/v2/rest/dataset/6019",
      );
      const url = meta.result?.distribution?.find((d) => d.resourceFormat === "XML")?.resourceDownloadUrl;
      if (!url) throw new Error("data.gov.tw catalogue entry has no XML file");
      const { text } = await getText(url);
      const cutoff = `${Number(ctx.today.slice(0, 4)) - 1}-01`;
      const pts = parseDgbasCpiYoy(text).filter(([d]) => d >= cutoff);
      if (!pts.length) throw new Error("no headline CPI year-on-year values found in the file");
      const res = emptyResult();
      res.series.set("TWD", { points: pts, source: "DGBAS consumer price index, headline, year-on-year %", sourceUrl: this.homepage, lag: { kind: "monthly", months: 1 } });
      return res;
    } catch (e) {
      return failAll(currencies, `DGBAS: ${(e as Error).message}`);
    }
  },
};
