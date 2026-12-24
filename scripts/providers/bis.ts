/**
 * Bank for International Settlements statistics API (stats.bis.org), no key.
 *  - policy_rate: central bank policy rates (WS_CBPOL), daily. Covers 28 of our 30 (not TWD, SGD).
 *    About a week behind; for China it is the 1-year Loan Prime Rate.
 *  - spot: US dollar exchange rates (WS_XRU), daily, all currencies. About a week behind.
 *    When the API is down, the same dataset is read from the BIS's download file instead.
 *  - cpi_yoy: consumer prices, year-on-year % (WS_LONG_CPI, unit 771). Covers 29 (not TWD).
 */
import { getBytes, getText, parseCsv, parseCsvRows } from "../lib/http";
import { readZipEntry } from "../lib/zip";
import { BIS_AREA, emptyResult, failAll, type DataProvider, type FetchContext, type Field, type ProviderResult } from "./types";

const API = "https://stats.bis.org/api/v1/data";
const ALL = Object.keys(BIS_AREA);
/** The whole policy-rate dataset as one small zip (about 0.3 MB), on a different server from the API. */
const POLICY_FILE = "https://data.bis.org/static/bulk/WS_CBPOL_csv_col.zip";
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

/**
 * The download file has one row per country and one column per day (or month): keep the daily rows,
 * from `start`, in the same shape as the API's answer.
 */
export function parsePolicyFile(csv: string, start: string): Map<string, [string, number][]> {
  const [head, ...rows] = parseCsvRows(csv);
  const freq = head?.indexOf("FREQ") ?? -1;
  const area = head?.indexOf("REF_AREA") ?? -1;
  if (freq < 0 || area < 0) throw new Error("unexpected layout in the BIS policy-rate file");
  const days = head.map((h, i) => [h, i] as const).filter(([h]) => /^\d{4}-\d{2}-\d{2}$/.test(h) && h >= start);
  const out = new Map<string, [string, number][]>();
  for (const r of rows) {
    if (r[freq] !== "D") continue;
    const points = days.filter(([, i]) => r[i] && Number.isFinite(Number(r[i]))).map(([d, i]) => [d, Number(r[i])] as [string, number]);
    if (points.length) out.set(r[area], points.sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  }
  return out;
}

async function policyRates(areas: string, log: (m: string) => void) {
  try {
    return group(await bisCsv("WS_CBPOL", `D.${areas}`, POLICY_START), "REF_AREA");
  } catch (e) {
    const zip = await getBytes(POLICY_FILE).catch((e2) => {
      throw new Error(`${(e as Error).message}; download file: ${(e2 as Error).message}`);
    });
    log(`  policy_rate              bis         API unavailable (${(e as Error).message}), so using the BIS download file`);
    return parsePolicyFile(readZipEntry(zip, (n) => n.endsWith(".csv")).toString("utf8"), POLICY_START);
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
    const areas = currencies.map((c) => BIS_AREA[c]).join("+");
    try {
      if (field === "policy_rate") {
        const g = await policyRates(areas, ctx.log);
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
        const rows = await bisCsv("WS_XRU", `D.${areas}..A`, ctx.historyStart);
        const g = group(rows.map((r) => ({ ...r, K: r.CURRENCY })), "K");
        for (const c of currencies) {
          const pts = g.get(c);
          if (!pts?.length) res.errors.set(c, "BIS: no USD exchange rate series");
          else res.series.set(c, { points: pts, source: "BIS US dollar exchange rates (daily)", sourceUrl: `https://data.bis.org/topics/XRU/BIS%2CWS_XRU%2C1.0/D.${BIS_AREA[c]}.${c}.A`, lag: { kind: "daily", businessDays: 7 } });
        }
      } else if (field === "cpi_yoy") {
        const start = `${Number(ctx.today.slice(0, 4)) - 1}-01`;
        const g = group(await bisCsv("WS_LONG_CPI", `M.${areas}.771`, start), "REF_AREA");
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
