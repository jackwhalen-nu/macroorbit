/**
 * Direct policy-rate feeds from central banks' own free, keyless APIs. These are fresher than the
 * BIS (about a week behind), so they are tried first; the BIS stays as the fallback and fills in
 * history where a feed only gives the current level (NBP, BNM).
 */
import { getJson, getText, parseCsv } from "../lib/http";
import { emptyResult, type DataProvider, type FetchContext, type Field, type ProviderResult, type Series } from "./types";

const MON: Record<string, string> = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };
const START = "2023-01-01";
const daily = (businessDays = 2) => ({ kind: "daily", businessDays }) as const;
const num = (s: string) => Number(String(s).replace(",", "."));
const pairs = (rows: [string, number][]) => rows.filter(([, v]) => Number.isFinite(v)).sort((a, b) => (a[0] < b[0] ? -1 : 1));

type Feed = (ctx: FetchContext) => Promise<Omit<Series, "lag"> & { lag?: Series["lag"] }>;

const FEEDS: Record<string, Feed> = {
  GBP: async () => {
    const { text } = await getText(
      "https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=01/Jan/2023&Dateto=now&SeriesCodes=IUDBEDR&CSVF=TN&UsingCodes=Y",
    );
    const points = pairs(
      parseCsv(text).map((r) => {
        const [d, m, y] = r.DATE.split(" ");
        return [`${y}-${MON[m]}-${d.padStart(2, "0")}`, num(r.IUDBEDR)];
      }),
    );
    return { points, source: "Bank of England database (Bank Rate, IUDBEDR)", sourceUrl: "https://www.bankofengland.co.uk/boeapps/database/Bank-Rate.asp", label: "Bank Rate" };
  },
  CAD: async () => {
    const j = await getJson<{ observations: { d: string; V39079?: { v: string } }[] }>(`https://www.bankofcanada.ca/valet/observations/V39079/json?start_date=${START}`);
    const points = pairs(j.observations.filter((o) => o.V39079).map((o) => [o.d, num(o.V39079!.v)]));
    return { points, source: "Bank of Canada Valet API (target for the overnight rate, V39079)", sourceUrl: "https://www.bankofcanada.ca/rates/interest-rates/canadian-interest-rates/", label: "Target for the overnight rate" };
  },
  AUD: async () => {
    const { text } = await getText("https://www.rba.gov.au/statistics/tables/csv/f1-data.csv");
    const lines = text.split(/\r?\n/);
    const ids = lines.find((l) => l.startsWith("Series ID"))?.split(",") ?? [];
    const col = ids.indexOf("FIRMMCRTD");
    if (col < 0) throw new Error("cash rate target column not found");
    const points = pairs(
      lines
        .map((l) => l.split(","))
        .filter((c) => /^\d{2}-[A-Za-z]{3}-\d{4}$/.test(c[0]) && c[col] !== "" && c[col] !== undefined)
        .map((c) => {
          const [d, m, y] = c[0].split("-");
          return [`${y}-${MON[m]}-${d}`, num(c[col])] as [string, number];
        })
        .filter(([d]) => d >= START),
    );
    return { points, source: "Reserve Bank of Australia, table F1 (cash rate target)", sourceUrl: "https://www.rba.gov.au/statistics/cash-rate/", label: "Cash rate target" };
  },
  SEK: async () => {
    const j = await getJson<{ date: string; value: number }[]>(`https://api.riksbank.se/swea/v1/Observations/SECBREPOEFF/${START}`);
    return { points: pairs(j.map((o) => [o.date, o.value])), source: "Sveriges Riksbank API (policy rate, SECBREPOEFF)", sourceUrl: "https://www.riksbank.se/en-gb/statistics/interest-rates-and-exchange-rates/", label: "Policy rate" };
  },
  NOK: async () => {
    const { text } = await getText(`https://data.norges-bank.no/api/data/IR/B.KPRA.SD.R?startPeriod=${START}&format=csv`);
    const points = pairs(parseCsv(text, ";").map((r) => [r.TIME_PERIOD, num(r.OBS_VALUE)]));
    return { points, source: "Norges Bank data API (key policy rate)", sourceUrl: "https://www.norges-bank.no/en/topics/Monetary-policy/Policy-rate/", label: "Policy rate" };
  },
  CHF: async () => {
    const { text } = await getText(`https://data.snb.ch/api/cube/snbgwdzid/data/csv/en?dimSel=D0(LZ)&fromDate=${START.slice(0, 7)}`);
    const body = text.slice(text.indexOf('"Date"'));
    const points = pairs(parseCsv(body, ";").filter((r) => r.D0 === "LZ").map((r) => [r.Date, num(r.Value)]));
    return { points, source: "SNB data portal (SNB policy rate)", sourceUrl: "https://data.snb.ch/en/topics/snb/cube/snbgwdzid", label: "SNB policy rate" };
  },
  BRL: async (ctx) => {
    const fmt = (iso: string) => iso.split("-").reverse().join("/");
    const j = await getJson<{ data: string; valor: string }[]>(
      `https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados?formato=json&dataInicial=${fmt(START)}&dataFinal=${fmt(ctx.today)}`,
    );
    const points = pairs(j.map((o) => [o.data.split("/").reverse().join("-"), num(o.valor)]));
    return { points, source: "Banco Central do Brasil SGS (Selic target, series 432)", sourceUrl: "https://www.bcb.gov.br/en/monetarypolicy/copomstatements", label: "Selic target" };
  },
  PLN: async (ctx) => {
    const { text } = await getText("https://static.nbp.pl/dane/stopy/stopy_procentowe.xml");
    const m = text.match(/<pozycja\s+id="ref"[^>]*oprocentowanie="([\d,.]+)"[^>]*obowiazuje_od="(\d{4}-\d{2}-\d{2})"/);
    if (!m) throw new Error("reference rate not found in NBP file");
    return {
      points: [[m[2], num(m[1])], [ctx.today, num(m[1])]],
      currentOnly: true,
      source: "Narodowy Bank Polski (reference rate)",
      sourceUrl: "https://nbp.pl/en/monetary-policy/mpc-decisions/basic-interest-rates/",
      label: "Reference rate",
    };
  },
  MYR: async (ctx) => {
    const j = await getJson<{ data: { date: string; new_opr_level: number } }>("https://api.bnm.gov.my/public/opr", { accept: "application/vnd.BNM.API.v1+json" });
    return {
      points: [[j.data.date, j.data.new_opr_level], [ctx.today, j.data.new_opr_level]],
      currentOnly: true,
      source: "Bank Negara Malaysia OpenAPI (Overnight Policy Rate)",
      sourceUrl: "https://www.bnm.gov.my/monetary-stability/opr-decisions",
      label: "Overnight Policy Rate",
    };
  },
};

export const centralBanks: DataProvider = {
  id: "cb-direct",
  name: "Central banks' own data APIs",
  homepage: "",
  terms: "Free public data; each series cites its central bank.",
  covers: { policy_rate: Object.keys(FEEDS) },
  async fetch(_field: Field, currencies: string[], ctx: FetchContext): Promise<ProviderResult> {
    const res = emptyResult();
    for (const c of currencies) {
      try {
        const s = await FEEDS[c](ctx);
        if (!s.points.length) throw new Error("no observations returned");
        res.series.set(c, { ...s, lag: s.lag ?? daily(2) });
      } catch (e) {
        res.errors.set(c, `${c} central bank feed: ${(e as Error).message}`);
      }
    }
    return res;
  },
};
