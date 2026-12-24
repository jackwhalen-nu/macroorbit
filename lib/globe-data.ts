/**
 * The slice of data/snapshot.json the globe needs, built on the server at build time and passed to
 * the client (Next.js serializes props into the page, so we send only what the globe uses — no
 * full snapshot: histories are sent compactly for the country panel sparklines).
 */
import type { DataPoint, PolicyRate, Snapshot } from "./schema";

export interface GField {
  v: number | null;
  asOf: string | null;
  source?: string;
  url?: string;
  stale?: string;
  missing?: string;
  na?: true;
}

/** [date, value] pairs, compact: day offsets from `start` and values. */
export interface CompactHistory {
  start: string | null;
  days: number[];
  values: number[];
}

export interface GCurrency {
  code: string;
  name: string;
  region: "G10" | "LATAM" | "EMEA" | "ASIA";
  countries: string[];
  pair: string | null;
  ndf: boolean;
  ndfNote?: string;
  centralBank: string;
  cbShort: string;
  spot: GField;
  moves: { "1d": number | null; "1m": number | null; ytd: number | null; from: { "1d": string | null; "1m": string | null; ytd: string | null }; missing?: string };
  policy: GField & {
    rateName: string;
    lastChange: { date: string; bp: number; direction: "hike" | "cut" } | null;
    lastDecision: { date: string; direction: "hike" | "hold" | "cut" } | null;
    noChangeSince?: string;
    nextMeeting: string | null;
    effectiveFrom?: string;
  };
  /** 1-year spot history, as quoted. */
  history: CompactHistory;
  /** What the time slider needs on top: quotes from just before `history`, year-end quotes, and [date, policy rate] changes. */
  past: { prior: CompactHistory; yearEnds: Record<string, number>; rates: [string, number][] };
  forwards: {
    asOf: string | null;
    source: string;
    /** Unit the points are quoted in (market convention), e.g. 0.0001; null for USD. */
    pip: number | null;
    stale?: string;
    missing?: string;
    na?: true;
    m3: { days: number; outright: number; points: number } | null;
    m12: { days: number; outright: number; points: number } | null;
  };
  cpi: GField;
  target: { v: number | null; type: string; index: string; low: number | null; high: number | null; url: string };
  inflationGap: GField;
  realRate: GField;
  carry: GField;
  yield10y: GField;
  currentAccount: GField;
  gdp: GField;
}

export interface GlobeData {
  asOfDate: string;
  generatedAt: string;
  currencies: GCurrency[];
}

const field = (p: DataPoint | PolicyRate): GField => ({
  v: p.value,
  asOf: p.as_of,
  ...(p.source && p.source !== "—" ? { source: p.source } : {}),
  ...(p.source_url ? { url: p.source_url } : {}),
  ...(p.stale && p.stale_reason ? { stale: p.stale_reason } : {}),
  ...(p.value === null && p.missing_reason ? { missing: p.missing_reason } : {}),
  ...(p.not_applicable ? { na: true as const } : {}),
});

const DAY = 86_400_000;
function compactHistory(h: [string, number][]): CompactHistory {
  if (!h.length) return { start: null, days: [], values: [] };
  const t0 = Date.parse(`${h[0][0]}T00:00:00Z`);
  return { start: h[0][0], days: h.map(([d]) => Math.round((Date.parse(`${d}T00:00:00Z`) - t0) / DAY)), values: h.map(([, v]) => v) };
}

/** Expand compact history back to [date, value] pairs. */
export function expandCompact(h: CompactHistory): [string, number][] {
  if (!h.start) return [];
  const t0 = Date.parse(`${h.start}T00:00:00Z`);
  return h.days.map((d, i) => [new Date(t0 + d * DAY).toISOString().slice(0, 10), h.values[i]]);
}

export function toGlobeData(s: Snapshot): GlobeData {
  return {
    asOfDate: s.as_of_date,
    generatedAt: s.generated_at_utc,
    currencies: s.currencies.map((c) => ({
      code: c.code,
      name: c.name,
      region: c.region,
      countries: c.countries,
      pair: c.pair,
      ndf: c.ndf,
      ...(c.ndf_note ? { ndfNote: c.ndf_note } : {}),
      centralBank: c.central_bank.name,
      cbShort: c.central_bank.short_name,
      spot: field(c.spot),
      moves: {
        "1d": c.moves_pct["1d"],
        "1m": c.moves_pct["1m"],
        ytd: c.moves_pct.ytd,
        from: c.moves_pct.from,
        ...(c.moves_pct.missing_reason ? { missing: c.moves_pct.missing_reason } : {}),
      },
      policy: {
        ...field(c.policy_rate),
        rateName: c.policy_rate.rate_name,
        lastChange: c.policy_rate.last_change ? { date: c.policy_rate.last_change.date, bp: c.policy_rate.last_change.bp, direction: c.policy_rate.last_change.direction } : null,
        lastDecision: c.policy_rate.last_decision,
        ...(c.policy_rate.no_change_since ? { noChangeSince: c.policy_rate.no_change_since } : {}),
        nextMeeting: c.policy_rate.next_meeting,
        ...(c.policy_rate.effective_from ? { effectiveFrom: c.policy_rate.effective_from } : {}),
      },
      history: compactHistory(c.history_1y),
      past: { prior: compactHistory(c.history_prior), yearEnds: c.year_end_quotes, rates: c.policy_rate.history_1y },
      forwards: {
        asOf: c.forwards.as_of,
        source: c.forwards.source,
        pip: c.forwards.pip,
        ...(c.forwards.stale && c.forwards.stale_reason ? { stale: c.forwards.stale_reason } : {}),
        ...(c.forwards.missing_reason ? { missing: c.forwards.missing_reason } : {}),
        ...(c.forwards.not_applicable ? { na: true as const } : {}),
        m3: c.forwards["3m"],
        m12: c.forwards["12m"],
      },
      cpi: field(c.cpi_yoy),
      target: {
        v: c.inflation_target.value,
        type: c.inflation_target.type,
        index: c.inflation_target.index,
        low: c.inflation_target.band_low,
        high: c.inflation_target.band_high,
        url: c.inflation_target.source,
      },
      inflationGap: field(c.inflation_vs_target),
      realRate: field(c.real_rate),
      carry: field(c.carry_vs_usd),
      yield10y: field(c.yield_10y),
      currentAccount: field(c.current_account_pct_gdp),
      gdp: field(c.gdp_growth),
    })),
  };
}
