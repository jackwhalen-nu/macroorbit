/**
 * Zod schemas for every MacroOrbit data file.
 *
 * Static (hand-maintained) files live in data/static/ and are validated by
 * `npm test`. The snapshot schema is added in Phase 1 Step 7.
 */
import { z } from "zod";

const IsoDate = z.iso.date(); // "YYYY-MM-DD"
const Ccy = z.string().regex(/^[A-Z]{3}$/, "3-letter ISO 4217 code");
const Iso3 = z.string().regex(/^[A-Z]{3}$/, "3-letter ISO 3166-1 alpha-3 code");
const Url = z.url({ protocol: /^https?$/ });

export const REGIONS = ["G10", "LATAM", "EMEA", "ASIA"] as const;
export const Region = z.enum(REGIONS);

/** How the pair is quoted vs USD. "base" is USD itself. */
export const QuoteStyle = z.enum(["USD/XXX", "XXX/USD", "base"]);

// ---------------------------------------------------------------------------
// data/static/currencies.json
// ---------------------------------------------------------------------------

export const CurrencyStatic = z
  .object({
    code: Ccy,
    name: z.string().min(1),
    region: Region,
    countries: z.array(Iso3).min(1),
    countries_source: Url,
    /** Market quoting convention vs USD, e.g. "USD/BRL", "EUR/USD". null for USD. */
    pair: z.string().regex(/^[A-Z]{3}\/[A-Z]{3}$/).nullable(),
    quote_style: QuoteStyle,
    ndf: z.boolean(),
    ndf_note: z.string().optional(),
    ndf_source: z.string().min(1),
    /** Unit the market quotes forward points in (0.0001, 0.01, 1 …); null for USD. */
    pip: z.number().positive().nullable(),
    pip_note: z.string().optional(),
    central_bank: z.object({
      name: z.string().min(1),
      short_name: z.string().min(1),
      url: Url,
    }),
  })
  .superRefine((c, ctx) => {
    const expected =
      c.quote_style === "base" ? null : c.quote_style === "USD/XXX" ? `USD/${c.code}` : `${c.code}/USD`;
    if (c.pair !== expected) {
      ctx.addIssue({ code: "custom", message: `${c.code}: pair ${c.pair} does not match quote_style ${c.quote_style}` });
    }
    const pipOk = c.quote_style === "base" ? c.pip === null : c.pip !== null && [1, 0.1, 0.01, 0.001, 0.0001].includes(c.pip);
    if (!pipOk) ctx.addIssue({ code: "custom", message: `${c.code}: pip must be null for USD, else one of 1, 0.1, 0.01, 0.001, 0.0001` });
  });

export const CurrenciesFile = z
  .object({
    updated: IsoDate,
    note: z.string().optional(),
    currencies: z.array(CurrencyStatic).length(30),
  })
  .superRefine((f, ctx) => {
    const seen = new Set<string>();
    for (const c of f.currencies) {
      if (seen.has(c.code)) ctx.addIssue({ code: "custom", message: `duplicate currency ${c.code}` });
      seen.add(c.code);
    }
    const countries = f.currencies.flatMap((c) => c.countries);
    const dup = countries.filter((x, i) => countries.indexOf(x) !== i);
    if (dup.length) ctx.addIssue({ code: "custom", message: `country mapped twice: ${dup.join(", ")}` });
  });

// ---------------------------------------------------------------------------
// data/static/inflation-targets.json
// ---------------------------------------------------------------------------

/**
 * point            single number, no formal band (e.g. 2%)
 * point_with_band  number with a tolerance band (e.g. 3% ± 1pp)
 * range            a range only (e.g. 1–3%); midpoint = centre of the range
 * ceiling          "below X%" style definition
 * none             no formal numeric target; midpoint is null
 */
export const TargetType = z.enum(["point", "point_with_band", "range", "ceiling", "none"]);

export const InflationTarget = z
  .object({
    currency: Ccy,
    central_bank: z.string().min(1),
    index: z.string().min(1),
    type: TargetType,
    /** Value used for "inflation vs target" (SPEC.md §4 overlay 5). */
    midpoint: z.number().nullable(),
    band_low: z.number().nullable(),
    band_high: z.number().nullable(),
    set_by: z.string().min(1),
    note: z.string().optional(),
    source_url: Url,
    checked: IsoDate,
  })
  .superRefine((t, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message: `${t.currency}: ${message}` });
    if (t.type === "none" && t.midpoint !== null) issue("type none must have midpoint null");
    if (t.type !== "none" && t.midpoint === null) issue("missing midpoint");
    if ((t.type === "point_with_band" || t.type === "range") && (t.band_low === null || t.band_high === null))
      issue("band required");
    if (t.band_low !== null && t.band_high !== null) {
      if (t.band_low > t.band_high) issue("band_low > band_high");
      if (t.midpoint !== null && (t.midpoint < t.band_low || t.midpoint > t.band_high)) issue("midpoint outside band");
    }
  });

export const InflationTargetsFile = z.object({
  updated: IsoDate,
  note: z.string().optional(),
  targets: z.array(InflationTarget).length(30),
});

// ---------------------------------------------------------------------------
// data/static/meetings.json
// ---------------------------------------------------------------------------

export const MeetingSchedule = z
  .object({
    currency: Ccy,
    central_bank: z.string().min(1),
    /** Scheduled policy-decision (announcement) dates, ascending. May be empty. */
    decisions: z.array(IsoDate),
    /** Last date the published calendar covers; past it we don't know the schedule. */
    calendar_through: IsoDate.nullable(),
    note: z.string().optional(),
    source_url: Url,
    checked: IsoDate,
  })
  .superRefine((m, ctx) => {
    const sorted = [...m.decisions].sort();
    if (sorted.join() !== m.decisions.join())
      ctx.addIssue({ code: "custom", message: `${m.currency}: decisions not in ascending order` });
    if (new Set(m.decisions).size !== m.decisions.length)
      ctx.addIssue({ code: "custom", message: `${m.currency}: duplicate decision date` });
    if (m.calendar_through && m.decisions.some((d) => d > m.calendar_through!))
      ctx.addIssue({ code: "custom", message: `${m.currency}: decision after calendar_through` });
  });

export const MeetingsFile = z.object({
  updated: IsoDate,
  note: z.string().optional(),
  meetings: z.array(MeetingSchedule).length(30),
});

// ---------------------------------------------------------------------------
// data/static/cpi-calendar.json (next headline CPI release per country, "On deck")
// ---------------------------------------------------------------------------

export const CpiRelease = z
  .object({
    currency: Ccy,
    publisher: z.string().min(1),
    /** Scheduled release dates we know of, ascending (may be empty when none is published). */
    releases: z.array(z.object({ date: IsoDate, period: z.string().min(1) })),
    note: z.string().optional(),
    source_url: Url,
    checked: IsoDate,
  })
  .superRefine((r, ctx) => {
    const d = r.releases.map((x) => x.date);
    if ([...d].sort().join() !== d.join()) ctx.addIssue({ code: "custom", message: `${r.currency}: releases not ascending` });
    if (!r.releases.length && !r.note) ctx.addIssue({ code: "custom", message: `${r.currency}: no release date, so a note is required` });
  });

export const CpiCalendarFile = z.object({
  updated: IsoDate,
  note: z.string().optional(),
  calendar: z.array(CpiRelease).length(30),
});

/** First CPI release on or after `today`, or null. */
export function nextCpiRelease(r: z.infer<typeof CpiRelease>, today: string) {
  return r.releases.find((x) => x.date >= today) ?? null;
}

// ---------------------------------------------------------------------------
// data/static/policy-rates-manual.json (hand-maintained policy rates, e.g. Taiwan)
// ---------------------------------------------------------------------------

export const ManualPolicyRatesFile = z.object({
  updated: IsoDate,
  note: z.string().optional(),
  rates: z.array(
    z.object({
      currency: Ccy,
      central_bank: z.string().min(1),
      rate_name: z.string().min(1),
      history: z
        .array(
          z.object({
            decision_date: IsoDate,
            effective: IsoDate,
            value: z.number(),
            previous: z.number().nullable(),
            source_url: Url,
          }),
        )
        .min(1),
      checked: IsoDate,
    }),
  ),
  /** Known slips in a source's past rates, each fixed from the central bank's own record. */
  corrections: z
    .array(z.object({ currency: Ccy, from: IsoDate, to: IsoDate, value: z.number(), reason: z.string().min(10), source_url: Url }))
    .default([]),
});

// ---------------------------------------------------------------------------
// data/summaries.json (written by `npm run summaries`, Phase 4)
// ---------------------------------------------------------------------------

/**
 * What Claude returns for one currency. Exported as JSON Schema to the CLI (`--json-schema`), so
 * keep it to plain types; the stricter rules live in SummaryItem and scripts/summaries/checks.ts.
 */
export const SummaryDraft = z.object({
  summary: z.string(),
  drivers: z.array(z.object({ text: z.string(), sources: z.array(z.object({ title: z.string(), url: z.string() })).min(1) })).min(2).max(4),
  watch_next: z.string(),
  desk_view: z.string(),
  no_fresh_news: z.boolean(),
  next_meeting: z.object({
    status: z.enum(["matches_snapshot", "differs", "not_found"]),
    date: z.string().nullable(),
    source_url: z.string().nullable(),
  }),
});
export type SummaryDraft = z.infer<typeof SummaryDraft>;

const HttpsUrl = z.url({ protocol: /^https$/ });

export const SummaryItem = z.object({
  code: Ccy,
  /** The day this summary was written ("Updated …"). */
  as_of: IsoDate,
  /** The snapshot date whose numbers it quotes. */
  data_as_of: IsoDate,
  summary: z.string().min(80).max(900),
  drivers: z
    .array(z.object({ text: z.string().min(20).max(320), sources: z.array(z.object({ title: z.string().min(1).max(200), url: HttpsUrl })).min(1).max(4) }))
    .min(2)
    .max(4),
  watch_next: z.string().min(10).max(260),
  no_fresh_news: z.boolean(),
  desk_view: z.string().min(10).max(300).nullable(),
});
export type SummaryItem = z.infer<typeof SummaryItem>;

export const SummariesFile = z
  .object({
    /** When `npm run summaries` last saved something; null before the first run. */
    generated_at_utc: z.iso.datetime().nullable(),
    engine: z.literal("claude-cli"),
    items: z.array(SummaryItem).max(30),
  })
  .superRefine((f, ctx) => {
    const codes = f.items.map((i) => i.code);
    if (new Set(codes).size !== codes.length) ctx.addIssue({ code: "custom", message: "duplicate currency in summaries" });
  });
export type SummariesFile = z.infer<typeof SummariesFile>;

// ---------------------------------------------------------------------------
// data/snapshot.json (written by `npm run fetch-data`)
// ---------------------------------------------------------------------------

/** "YYYY-MM-DD" (daily), "YYYY-MM" (monthly) or "YYYY" (annual). */
const AsOf = z.string().regex(/^\d{4}(-\d{2}(-\d{2})?)?$/, "YYYY, YYYY-MM or YYYY-MM-DD");

const pointBase = {
  value: z.number().nullable(),
  as_of: AsOf.nullable(),
  source: z.string(),
  source_url: z.string().optional(),
  stale: z.boolean(),
  stale_reason: z.string().optional(),
  missing_reason: z.string().optional(),
  /** The field doesn't apply (e.g. USD spot, Singapore policy rate). */
  not_applicable: z.boolean().optional(),
};

type PointLike = {
  value: number | null;
  as_of: string | null;
  stale: boolean;
  stale_reason?: string;
  missing_reason?: string;
};

function checkPoint(p: PointLike, ctx: z.RefinementCtx) {
  if (p.value === null && !p.missing_reason) ctx.addIssue({ code: "custom", message: "null value needs a missing_reason" });
  if (p.value !== null && !Number.isFinite(p.value)) ctx.addIssue({ code: "custom", message: "value must be a finite number" });
  if (p.value !== null && !p.as_of) ctx.addIssue({ code: "custom", message: "value needs an as_of date" });
  if (p.stale && !p.stale_reason) ctx.addIssue({ code: "custom", message: "stale value needs a stale_reason" });
}

export const DataPoint = z.object(pointBase).superRefine(checkPoint);

export const PolicyRate = z
  .object({
    ...pointBase,
    rate_name: z.string(),
    /** Set when the latest value is an announced rate that takes effect on this (future) date. */
    effective_from: IsoDate.optional(),
    last_change: z
      .object({ date: IsoDate, effective: IsoDate, bp: z.number(), direction: z.enum(["hike", "cut"]) })
      .nullable(),
    /** When last_change is null: the start of the history we checked. */
    no_change_since: IsoDate.optional(),
    last_decision: z.object({ date: IsoDate, direction: z.enum(["hike", "hold", "cut"]) }).nullable(),
    next_meeting: IsoDate.nullable(),
    /**
     * The past year of the rate, for the time slider: [date, rate] from the day each rate took effect.
     * The first entry is the rate at the start of the year (or of the source's history, if later).
     */
    history_1y: z.array(z.tuple([IsoDate, z.number()])),
  })
  .superRefine(checkPoint);

const MovePct = z.number().nullable();
export const Moves = z.object({
  "1d": MovePct,
  "1m": MovePct,
  ytd: MovePct,
  from: z.object({ "1d": IsoDate.nullable(), "1m": IsoDate.nullable(), ytd: IsoDate.nullable() }),
  missing_reason: z.string().optional(),
});

const ForwardQuoteSchema = z.object({ days: z.number().int().positive(), outright: z.number().positive(), points: z.number() });
export const Forwards = z
  .object({
    basis: z.literal("theoretical"),
    day_count: z.literal("ACT/360"),
    /** Unit the points are quoted in (market convention for the pair). */
    pip: z.number().positive().nullable(),
    as_of: IsoDate.nullable(),
    source: z.string(),
    stale: z.boolean(),
    stale_reason: z.string().optional(),
    missing_reason: z.string().optional(),
    not_applicable: z.boolean().optional(),
    "3m": ForwardQuoteSchema.nullable(),
    "12m": ForwardQuoteSchema.nullable(),
  })
  .superRefine((f, ctx) => {
    if ((f["3m"] === null || f["12m"] === null) && !f.missing_reason)
      ctx.addIssue({ code: "custom", message: "missing forwards need a missing_reason" });
    if (f.stale && !f.stale_reason) ctx.addIssue({ code: "custom", message: "stale forwards need a stale_reason" });
  });

export const SnapshotCurrency = z.object({
  code: Ccy,
  name: z.string(),
  region: Region,
  countries: z.array(Iso3).min(1),
  pair: z.string().nullable(),
  quote_style: QuoteStyle,
  ndf: z.boolean(),
  ndf_note: z.string().optional(),
  central_bank: z.object({ name: z.string(), short_name: z.string(), url: Url }),
  spot: DataPoint,
  moves_pct: Moves,
  history_1y: z.array(z.tuple([IsoDate, z.number().positive()])),
  /** The weeks just before history_1y, so the time slider can show 1-month moves from its first day. */
  history_prior: z.array(z.tuple([IsoDate, z.number().positive()])),
  /** Last quote of each past calendar year ("2025": 5.47), for year-to-date moves on past dates. */
  year_end_quotes: z.record(z.string().regex(/^\d{4}$/), z.number().positive()),
  policy_rate: PolicyRate,
  cpi_yoy: DataPoint,
  inflation_target: z.object({
    value: z.number().nullable(),
    type: TargetType,
    band_low: z.number().nullable(),
    band_high: z.number().nullable(),
    index: z.string(),
    source: Url,
    missing_reason: z.string().optional(),
  }),
  inflation_vs_target: DataPoint,
  real_rate: DataPoint,
  carry_vs_usd: DataPoint,
  forwards: Forwards,
  gdp_growth: DataPoint,
  current_account_pct_gdp: DataPoint,
  yield_10y: DataPoint,
});

export const Snapshot = z
  .object({
    schema_version: z.literal(1),
    generated_at_utc: z.iso.datetime(),
    as_of_date: IsoDate,
    base: z.literal("USD"),
    sources: z.array(z.object({ id: z.string(), name: z.string(), homepage: z.string(), terms: z.string() })),
    currencies: z.array(SnapshotCurrency).length(30),
  })
  .superRefine((s, ctx) => {
    const codes = s.currencies.map((c) => c.code);
    if (new Set(codes).size !== codes.length) ctx.addIssue({ code: "custom", message: "duplicate currency in snapshot" });
  });

export type Snapshot = z.infer<typeof Snapshot>;
export type SnapshotCurrency = z.infer<typeof SnapshotCurrency>;
export type DataPoint = z.infer<typeof DataPoint>;
export type PolicyRate = z.infer<typeof PolicyRate>;

export type CurrencyStatic = z.infer<typeof CurrencyStatic>;
export type InflationTarget = z.infer<typeof InflationTarget>;
export type MeetingSchedule = z.infer<typeof MeetingSchedule>;

/** First scheduled decision strictly after `today` (YYYY-MM-DD), or null if none is known. */
export function nextDecision(m: MeetingSchedule, today: string): string | null {
  return m.decisions.find((d) => d > today) ?? null;
}
