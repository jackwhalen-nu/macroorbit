/**
 * National official sources for the currencies the ECB doesn't publish.
 *  - datosgovco: Colombia's official TRM (Superintendencia Financiera) on datos.gov.co, no key.
 *  - bcrp:       Peru interbank USD/PEN (sell), Banco Central de Reserva del Perú API, no key.
 *  - bcch:       Chile "dólar observado", Banco Central de Chile SIETE API. Needs a free account:
 *                BCCH_USER / BCCH_PASS in .env.local. Without them it reports an error and the
 *                pipeline falls back to the next source (BIS).
 */
import { env } from "../lib/env";
import { getJson } from "../lib/http";
import { emptyResult, failAll, type DataProvider, type FetchContext, type Field, type ProviderResult } from "./types";

const SPANISH_MONTH: Record<string, string> = { Ene: "01", Feb: "02", Mar: "03", Abr: "04", May: "05", Jun: "06", Jul: "07", Ago: "08", Set: "09", Sep: "09", Oct: "10", Nov: "11", Dic: "12" };

export const datosGovCo: DataProvider = {
  id: "datosgovco",
  name: "datos.gov.co (Superintendencia Financiera de Colombia TRM)",
  homepage: "https://www.datos.gov.co/Econom-a-y-Finanzas/Tasa-de-Cambio-Representativa-del-Mercado-TRM/32sa-8pi3",
  terms: "Colombian government open data; cite the source.",
  covers: { spot: ["COP"] },
  async fetch(_field: Field, currencies: string[], ctx: FetchContext): Promise<ProviderResult> {
    try {
      const url = `https://www.datos.gov.co/resource/32sa-8pi3.json?$where=vigenciadesde>='${ctx.historyStart}T00:00:00'&$order=vigenciadesde ASC&$limit=1000`;
      const rows = await getJson<{ vigenciadesde: string; vigenciahasta: string; valor: string }[]>(encodeURI(url));
      // Each TRM is valid from vigenciadesde to vigenciahasta (weekends share Friday's/Monday's value).
      // Keep one point per weekday it applies to, but never a date after today.
      const pts: [string, number][] = [];
      for (const r of rows) {
        const from = r.vigenciadesde.slice(0, 10);
        if (from > ctx.today) continue;
        pts.push([from, Number(r.valor)]);
      }
      const res = emptyResult();
      res.series.set("COP", { points: pts, source: "Superfinanciera TRM via datos.gov.co", sourceUrl: this.homepage, lag: { kind: "daily", businessDays: 1 } });
      return res;
    } catch (e) {
      return failAll(currencies, `datos.gov.co: ${(e as Error).message}`);
    }
  },
};

export const bcrp: DataProvider = {
  id: "bcrp",
  name: "Banco Central de Reserva del Perú",
  homepage: "https://estadisticas.bcrp.gob.pe/estadisticas/series/diarias/resultados/PD04638PD/html",
  terms: "Public statistics; cite the BCRP.",
  covers: { spot: ["PEN"] },
  async fetch(_field: Field, currencies: string[], ctx: FetchContext): Promise<ProviderResult> {
    try {
      const j = await getJson<{ periods?: { name: string; values: string[] }[] }>(
        `https://estadisticas.bcrp.gob.pe/estadisticas/series/api/PD04638PD/json/${ctx.historyStart}/${ctx.today}`,
      );
      const pts: [string, number][] = [];
      for (const p of j.periods ?? []) {
        const m = p.name.match(/^(\d{2})\.(\w{3})\.(\d{2})$/); // "21.Dic.26"
        const v = Number(p.values?.[0]);
        if (!m || !SPANISH_MONTH[m[2]] || !Number.isFinite(v)) continue; // "n.d." = not yet available
        pts.push([`20${m[3]}-${SPANISH_MONTH[m[2]]}-${m[1]}`, Number(v.toFixed(4))]);
      }
      const res = emptyResult();
      res.series.set("PEN", { points: pts, source: "BCRP interbank USD/PEN, sell (PD04638PD)", sourceUrl: this.homepage, lag: { kind: "daily", businessDays: 2 } });
      return res;
    } catch (e) {
      return failAll(currencies, `BCRP: ${(e as Error).message}`);
    }
  },
};

export const bcch: DataProvider = {
  id: "bcch",
  name: "Banco Central de Chile (SIETE API)",
  homepage: "https://si3.bcentral.cl/Siete/en/Siete/API",
  terms: "Free with a registered account; cite the BCCh.",
  covers: { spot: ["CLP"] },
  async fetch(_field: Field, currencies: string[], ctx: FetchContext): Promise<ProviderResult> {
    const user = env("BCCH_USER");
    const pass = env("BCCH_PASS");
    if (!user || !pass) return failAll(currencies, "BCCh API credentials (BCCH_USER/BCCH_PASS) not set");
    try {
      const q = new URLSearchParams({ user, pass, firstdate: ctx.historyStart, lastdate: ctx.today, timeseries: "F073.TCO.PRE.Z.D", function: "GetSeries" });
      const j = await getJson<{ Codigo: number; Descripcion: string; Series?: { Obs?: { indexDateString: string; value: string; statusCode: string }[] } }>(
        `https://si3.bcentral.cl/SieteRestWS/SieteRestWS.ashx?${q}`,
        { cacheKey: `bcch:F073.TCO.PRE.Z.D:${ctx.historyStart}:${ctx.today}` },
      );
      if (j.Codigo !== 0) throw new Error(`API answered: ${j.Descripcion}`);
      const pts: [string, number][] = (j.Series?.Obs ?? [])
        .filter((o) => o.statusCode === "OK" && Number.isFinite(Number(o.value)))
        .map((o) => {
          const [d, m, y] = o.indexDateString.split("-");
          return [`${y}-${m}-${d}`, Number(o.value)] as [string, number];
        });
      const res = emptyResult();
      res.series.set("CLP", { points: pts, source: "Banco Central de Chile, dólar observado (F073.TCO.PRE.Z.D)", sourceUrl: this.homepage, lag: { kind: "daily", businessDays: 1 } });
      return res;
    } catch (e) {
      return failAll(currencies, `BCCh: ${(e as Error).message}`);
    }
  },
};

