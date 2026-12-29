/**
 * Bank for International Settlements statistics API (stats.bis.org), no key.
 *  - policy_rate: central bank policy rates (WS_CBPOL), daily. Covers 28 of our 30 (not TWD, SGD).
 *    About a week behind; for China it is the 1-year Loan Prime Rate.
 *  - spot: US dollar exchange rates (WS_XRU), daily, all currencies. About a week behind.
 *  - cpi_yoy: consumer prices, year-on-year % (WS_LONG_CPI, unit 771). Covers 29 (not TWD).
 * When the API is down, the same datasets are read from the BIS's download files instead.
 */
import { getBytes, getText, parseCsv, parseCsvRows } from "../lib/http";
import { readZipEntry } from "../lib/zip";
import { BIS_AREA, emptyResult, failAll, type DataProvider, type FetchContext, type Field, type ProviderResult } from "./types";

const API = "https://stats.bis.org/api/v1/data";
const ALL = Object.keys(BIS_AREA);
/** Each whole dataset as one zip, on a different server from the API: rates 0.3 MB, CPI 0.5 MB, FX 5 MB. */
const fileUrl = (flow: string) => `https://data.bis.org/static/bulk/${flow}_csv_col.zip`;
const POLICY_START = "2023-01-01";

async function bisCsv(flow: string, key: string, start: string) {
  const { text } = await getText(`${API}/${flow}/${key}/all?startPeriod=${start}&format=csv`, { accept: "text/csv", delayMs: 1500 });
  return parseCsv(text);
}

function group(rows: Record<string, string>[], keyCol: string) {
  const m = new Map<string, [string, number][]>();
  for (const r of rows) {
    if (!r.OBS_VALUE || r.OBS_VALUE === "NaN") continue;
    const v = Number(r.OBS_VALUE);
    if (!Number.isFinite(v)) continue;
    if (!m.has(r[keyCol])) m.set(r[keyCol], []);
    m.get(r[keyCol])!.push([r.TIME_PERIOD, v]);
  }
  for (const pts of m.values()) pts.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return m;
}

export interface BisFileQuery {
  freq: "D" | "M";
  /** BIS country codes to keep. */
  areas: string[];
  /** Other columns that must match, e.g. { UNIT_MEASURE: "771" }. */
  where?: Record<string, string>;
  /** The column that names each series: REF_AREA, or CURRENCY for exchange rates. */
  keyCol: string;
  /** First period to keep: a day, or a month for monthly data. */
  start: string;
}

/**
 * A BIS download file has one row per series and one column per day, month, quarter or year. This keeps
 * the series asked for, in the same shape as the API's answer. The exchange-rate file unpacks to 50 MB,
 * so each line's first cells decide whether the rest of it is read at all.
 */
export function parseBisFile(csv: string, q: BisFileQuery): Map<string, [string, number][]> {
  const lineEnd = (from: number) => (csv.indexOf("\n", from) < 0 ? csv.length : csv.indexOf("\n", from));
  const headEnd = lineEnd(0);
  const head = (parseCsvRows(csv.slice(csv.charCodeAt(0) === 0xfeff ? 1 : 0, headEnd))[0] ?? []).map((h) => h.trim());
  const col = (name: string) => {
    const i = head.indexOf(name);
    if (i < 0) throw new Error(`unexpected layout in the BIS download file (no ${name} column)`);
    return i;
  };
  const [freq, area, key] = [col("FREQ"), col("REF_AREA"), col(q.keyCol)];
  const where = Object.entries(q.where ?? {}).map(([name, v]) => [col(name), v] as const);
  const period = q.freq === "D" ? /^\d{4}-\d{2}-\d{2}$/ : /^\d{4}-\d{2}$/;
  const periods = head.map((h, i) => [h, i] as const).filter(([h]) => period.test(h) && h >= q.start);
  const areas = new Set(q.areas);

  const out = new Map<string, [string, number][]>();
  for (let at = headEnd + 1; at < csv.length; ) {
    const end = lineEnd(at);
    const first = parseCsvRows(csv.slice(at, Math.min(end, at + 400)))[0] ?? [];
    if (first[freq] === q.freq && areas.has(first[area])) {
      const r = parseCsvRows(csv.slice(at, end))[0];
      if (r.length !== head.length) throw new Error("unexpected layout in the BIS download file (uneven rows)");
      if (where.every(([i, v]) => r[i] === v)) {
        const points = periods.filter(([, i]) => r[i] && Number.isFinite(Number(r[i]))).map(([d, i]) => [d, Number(r[i])] as [string, number]);
        if (points.length) out.set(r[key], points.sort((a, b) => (a[0] < b[0] ? -1 : 1)));
      }
    }
    at = end + 1;
  }
  return out;
}

/** One dataset's series from the API, or from its download file when the API is down. */
async function load(field: Field, flow: string, apiKey: string, q: BisFileQuery, log: (m: string) => void) {
  try {
    return group(await bisCsv(flow, apiKey, q.start), q.keyCol);
  } catch (e) {
    const problem = (e as Error).message;
    try {
      const zip = await getBytes(fileUrl(flow));
      const series = parseBisFile(readZipEntry(zip, (n) => n.endsWith(".csv")).toString("utf8"), q);
      log(`  ${field.padEnd(24)} bis         API unavailable (${problem}), so using the BIS download file`);
      return series;
    } catch (e2) {
      throw new Error(`${problem}; download file: ${(e2 as Error).message}`);
    }
  }
}

const RATE_LABEL: Record<string, string> = { CNY: "1-year Loan Prime Rate (as reported by the BIS)" };

export const bis: DataProvider = {
  id: "bis",
  name: "Bank for International Settlements",
  homepage: "https://data.bis.org",
  terms: "Free; cite the BIS (and the national source where shown).",
  covers: {
    policy_rate: ALL.filter((c) => c !== "TWD" && c !== "SGD"),
    spot: ALL.filter((c) => c !== "USD"),
    cpi_yoy: ALL.filter((c) => c !== "TWD"),
  },

  async fetch(field: Field, currencies: string[], ctx: FetchContext): Promise<ProviderResult> {
    const res = emptyResult();
    const areas = currencies.map((c) => BIS_AREA[c]);
    try {
      if (field === "policy_rate") {
        const g = await load(field, "WS_CBPOL", `D.${areas.join("+")}`, { freq: "D", areas, keyCol: "REF_AREA", start: POLICY_START }, ctx.log);
        for (const c of currencies) {
          const pts = g.get(BIS_AREA[c]);
          if (!pts?.length) res.errors.set(c, "BIS: no policy rate series");
          else
            res.series.set(c, {
              points: pts,
              source: "BIS central bank policy rates",
              sourceUrl: `https://data.bis.org/topics/CBPOL/BIS%2CWS_CBPOL%2C1.0/D.${BIS_AREA[c]}`,
              lag: { kind: "daily", businessDays: 7 },
              label: RATE_LABEL[c] ?? "Policy rate (BIS)",
            });
        }
      } else if (field === "spot") {
        const g = await load(field, "WS_XRU", `D.${areas.join("+")}..A`, { freq: "D", areas, where: { COLLECTION: "A" }, keyCol: "CURRENCY", start: ctx.historyStart }, ctx.log);
        for (const c of currencies) {
          const pts = g.get(c);
          if (!pts?.length) res.errors.set(c, "BIS: no USD exchange rate series");
          else res.series.set(c, { points: pts, source: "BIS US dollar exchange rates (daily)", sourceUrl: `https://data.bis.org/topics/XRU/BIS%2CWS_XRU%2C1.0/D.${BIS_AREA[c]}.${c}.A`, lag: { kind: "daily", businessDays: 7 } });
        }
      } else if (field === "cpi_yoy") {
        const start = `${Number(ctx.today.slice(0, 4)) - 1}-01`;
        const g = await load(field, "WS_LONG_CPI", `M.${areas.join("+")}.771`, { freq: "M", areas, where: { UNIT_MEASURE: "771" }, keyCol: "REF_AREA", start }, ctx.log);
        for (const c of currencies) {
          const pts = g.get(BIS_AREA[c]);
          if (!pts?.length) res.errors.set(c, "BIS: no CPI series");
          else res.series.set(c, { points: pts.map(([d, v]) => [d.slice(0, 7), Number(v.toFixed(2))]), source: "BIS consumer prices, year-on-year %", sourceUrl: `https://data.bis.org/topics/CPI/BIS%2CWS_LONG_CPI%2C1.0/M.${BIS_AREA[c]}.771`, lag: { kind: "monthly", months: 2 } });
        }
      }
    } catch (e) {
      return failAll(currencies, `BIS: ${(e as Error).message}`);
    }
    return res;
  },
};
