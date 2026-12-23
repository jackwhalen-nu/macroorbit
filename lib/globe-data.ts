/**
 * The slice of data/snapshot.json the globe needs, built on the server at build time and passed to
 * the client (Next.js serializes props into the page, so we send only what the globe uses — no
 * 1-year histories until the country panel needs them in Phase 3).
 */
import type { DataPoint, PolicyRate, Snapshot } from "./schema";

export interface GField {
  v: number | null;
  asOf: string | null;
  source?: string;
  stale?: string;
  missing?: string;
  na?: true;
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
  cpi: GField;
  target: { v: number | null; type: string; index: string };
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
  ...(p.stale && p.stale_reason ? { stale: p.stale_reason } : {}),
  ...(p.value === null && p.missing_reason ? { missing: p.missing_reason } : {}),
  ...(p.not_applicable ? { na: true as const } : {}),
});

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
      cpi: field(c.cpi_yoy),
      target: { v: c.inflation_target.value, type: c.inflation_target.type, index: c.inflation_target.index },
      inflationGap: field(c.inflation_vs_target),
      realRate: field(c.real_rate),
      carry: field(c.carry_vs_usd),
      yield10y: field(c.yield_10y),
      currentAccount: field(c.current_account_pct_gdp),
      gdp: field(c.gdp_growth),
    })),
  };
}
