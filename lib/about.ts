/**
 * Data for the About page (SPEC.md §10), computed from the snapshot when the site is built, so the
 * worked example and the source list always match the numbers on the globe.
 */
import { splitPair } from "./forwards";
import type { DataPoint, Snapshot, SnapshotCurrency } from "./schema";

// ---------------- Theoretical forwards ----------------

export interface ForwardLine {
  pair: string;
  base: string;
  quote: string;
  spot: number;
  basePct: number;
  quotePct: number;
  pip: number;
  asOf: string;
  stale: boolean;
  m3: { days: number; outright: number; points: number };
  m12: { days: number; outright: number; points: number };
}

/** One pair's forwards with the inputs behind them, or null if any piece is missing today. */
export function forwardLine(snap: Snapshot, code: string): ForwardLine | null {
  const c = snap.currencies.find((x) => x.code === code);
  if (!c?.pair || c.spot.value === null || c.forwards.pip === null || !c.forwards.as_of) return null;
  const m3 = c.forwards["3m"];
  const m12 = c.forwards["12m"];
  const [base, quote] = splitPair(c.pair);
  const rate = (ccy: string) => snap.currencies.find((x) => x.code === ccy)?.policy_rate.value ?? null;
  const basePct = rate(base);
  const quotePct = rate(quote);
  if (!m3 || !m12 || basePct === null || quotePct === null) return null;
  return { pair: c.pair, base, quote, spot: c.spot.value, basePct, quotePct, pip: c.forwards.pip, asOf: c.forwards.as_of, stale: c.forwards.stale, m3, m12 };
}

/** The step-by-step example: USD/BRL (a wide rate gap), or the next pair that is complete and fresh. */
export function workedExample(snap: Snapshot): ForwardLine | null {
  const lines = ["BRL", "GBP", "EUR", "CAD", "PLN"].map((c) => forwardLine(snap, c)).filter((l) => l !== null);
  return lines.find((l) => !l.stale) ?? lines[0] ?? null;
}

// ---------------- Sources ----------------

export interface SourceUse {
  name: string;
  url: string;
  codes: string[];
  note?: string;
  /** Set when each currency has its own link (central banks that publish directly). */
  members?: { name: string; url: string }[];
}

type Rule = { match: RegExp; name: string; url: string; note?: string };
/** Publishers that cover many currencies get one name and one landing page. */
const RULES: Record<"spot" | "policy" | "cpi" | "macro" | "yields", Rule[]> = {
  spot: [
    { match: /^ECB/, name: "European Central Bank reference rates", url: "https://data.ecb.europa.eu/data/datasets/EXR" },
    { match: /^BIS/, name: "Bank for International Settlements (BIS)", url: "https://data.bis.org/topics/XRU", note: "about a week behind" },
    { match: /^Superfinanciera/, name: "Superintendencia Financiera de Colombia", url: "https://www.datos.gov.co/Econom-a-y-Finanzas/Tasa-de-Cambio-Representativa-del-Mercado-TRM/32sa-8pi3" },
    { match: /^BCRP/, name: "Banco Central de Reserva del Perú", url: "https://estadisticas.bcrp.gob.pe" },
    { match: /^Federal Reserve H\.10/, name: "Federal Reserve, via FRED", url: "https://fred.stlouisfed.org/series/DEXTAUS", note: "a few days behind" },
    { match: /^Banco Central de Chile/, name: "Banco Central de Chile", url: "https://si3.bcentral.cl/Siete/en" },
  ],
  policy: [{ match: /^BIS/, name: "Bank for International Settlements (BIS)", url: "https://data.bis.org/topics/CBPOL", note: "about a week behind" }],
  cpi: [
    { match: /^BIS/, name: "Bank for International Settlements (BIS)", url: "https://data.bis.org/topics/CPI", note: "1 to 2 months behind the national release" },
    { match: /^DGBAS/, name: "Taiwan’s statistics office (DGBAS)", url: "https://data.gov.tw/en/datasets/6019" },
  ],
  macro: [{ match: /^IMF/, name: "IMF World Economic Outlook", url: "https://www.imf.org/external/datamapper", note: "recent years can be IMF estimates" }],
  yields: [
    { match: /^FRED: 10-year Treasury/, name: "Federal Reserve, via FRED", url: "https://fred.stlouisfed.org/series/DGS10", note: "daily" },
    { match: /^ECB/, name: "European Central Bank yield curve", url: "https://data.ecb.europa.eu/data/datasets/YC", note: "daily" },
    { match: /^OECD/, name: "OECD, via FRED", url: "https://fred.stlouisfed.org", note: "monthly averages" },
  ],
};

/**
 * Who a set of numbers came from, most-used first. A source with no rule is still listed under its
 * own name, so a new or fallback source can never go uncredited.
 */
export function sourceUses(points: { code: string; bank: string; point: DataPoint }[], kind: keyof typeof RULES): SourceUse[] {
  const out = new Map<string, SourceUse>();
  const direct: SourceUse = { name: "Central banks’ own published data", url: "", codes: [], members: [] };
  for (const { code, bank, point } of points) {
    if (point.value === null) continue;
    const rule = RULES[kind].find((r) => r.match.test(point.source));
    if (!rule && kind === "policy") {
      direct.codes.push(code);
      direct.members!.push({ name: bank, url: point.source_url ?? "" });
      continue;
    }
    const key = rule?.name ?? point.source;
    const use = out.get(key) ?? { name: key, url: rule?.url ?? point.source_url ?? "", codes: [], ...(rule?.note ? { note: rule.note } : {}) };
    use.codes.push(code);
    out.set(key, use);
  }
  return [...(direct.codes.length ? [direct] : []), ...out.values()].sort((a, b) => b.codes.length - a.codes.length);
}

export interface SourceGroup {
  label: string;
  updates: string;
  uses: SourceUse[];
  /** Currencies with no number at all, shown as a gap rather than hidden. */
  missing: string[];
}

export function sourceGroups(snap: Snapshot): SourceGroup[] {
  const pick = (get: (c: SnapshotCurrency) => DataPoint) => snap.currencies.map((c) => ({ code: c.code, bank: c.central_bank.short_name, point: get(c) }));
  const group = (label: string, updates: string, kind: keyof typeof RULES, get: (c: SnapshotCurrency) => DataPoint): SourceGroup => {
    const points = pick(get);
    return { label, updates, uses: sourceUses(points, kind), missing: points.filter((p) => p.point.value === null && !p.point.not_applicable).map((p) => p.code) };
  };
  return [
    group("Spot rates and history", "Each business day", "spot", (c) => c.spot),
    group("Policy rates", "At each decision", "policy", (c) => c.policy_rate),
    group("Inflation (CPI)", "Monthly", "cpi", (c) => c.cpi_yoy),
    group("GDP growth and current account", "Twice a year", "macro", (c) => c.gdp_growth),
    group("10-year yields", "Daily or monthly", "yields", (c) => c.yield_10y),
  ];
}
