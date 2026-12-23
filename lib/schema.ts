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

export type CurrencyStatic = z.infer<typeof CurrencyStatic>;
export type InflationTarget = z.infer<typeof InflationTarget>;
export type MeetingSchedule = z.infer<typeof MeetingSchedule>;

/** First scheduled decision strictly after `today` (YYYY-MM-DD), or null if none is known. */
export function nextDecision(m: MeetingSchedule, today: string): string | null {
  return m.decisions.find((d) => d > today) ?? null;
}
