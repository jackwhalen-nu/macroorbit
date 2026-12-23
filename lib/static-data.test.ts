import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { CpiCalendarFile, CurrenciesFile, InflationTargetsFile, MeetingsFile } from "./schema";

const load = (name: string) => JSON.parse(readFileSync(join(__dirname, "..", "data", "static", name), "utf8"));

/** SPEC.md §3 coverage, by region. */
const SPEC_COVERAGE = {
  G10: ["USD", "EUR", "JPY", "GBP", "CHF", "CAD", "AUD", "NZD", "SEK", "NOK"],
  LATAM: ["BRL", "MXN", "CLP", "COP", "PEN"],
  EMEA: ["ZAR", "TRY", "PLN", "HUF", "CZK", "ILS"],
  ASIA: ["CNY", "INR", "IDR", "KRW", "TWD", "PHP", "THB", "MYR", "SGD"],
};
const ALL = Object.values(SPEC_COVERAGE).flat().sort();
/** SPEC.md §3 NDF list. */
const SPEC_NDF = ["BRL", "CLP", "COP", "PEN", "INR", "IDR", "KRW", "TWD", "PHP", "MYR"].sort();

describe("data/static/currencies.json", () => {
  const file = CurrenciesFile.parse(load("currencies.json"));

  test("covers exactly the 30 SPEC.md §3 currencies, in the right regions", () => {
    expect(file.currencies.map((c) => c.code).sort()).toEqual(ALL);
    for (const [region, codes] of Object.entries(SPEC_COVERAGE)) {
      expect(file.currencies.filter((c) => c.region === region).map((c) => c.code).sort()).toEqual([...codes].sort());
    }
  });

  test("NDF flags match SPEC.md §3", () => {
    expect(file.currencies.filter((c) => c.ndf).map((c) => c.code).sort()).toEqual(SPEC_NDF);
  });

  test("only EUR, GBP, AUD and NZD are quoted XXX/USD", () => {
    expect(file.currencies.filter((c) => c.quote_style === "XXX/USD").map((c) => c.code).sort()).toEqual(
      ["AUD", "EUR", "GBP", "NZD"],
    );
  });
});

const bankOf = () => {
  const cur = CurrenciesFile.parse(load("currencies.json"));
  return new Map(cur.currencies.map((c) => [c.code, c.central_bank.short_name]));
};

describe("data/static/inflation-targets.json", () => {
  const file = InflationTargetsFile.parse(load("inflation-targets.json"));
  test("one entry per covered currency", () => {
    expect(file.targets.map((t) => t.currency).sort()).toEqual(ALL);
  });
  test("central bank names match currencies.json", () => {
    const banks = bankOf();
    for (const t of file.targets) expect(t.central_bank, t.currency).toBe(banks.get(t.currency));
  });
});

describe("data/static/meetings.json", () => {
  const file = MeetingsFile.parse(load("meetings.json"));
  test("one entry per covered currency", () => {
    expect(file.meetings.map((m) => m.currency).sort()).toEqual(ALL);
  });
  test("central bank names match currencies.json", () => {
    const banks = bankOf();
    for (const m of file.meetings) expect(m.central_bank, m.currency).toBe(banks.get(m.currency));
  });
});

describe("data/static/cpi-calendar.json", () => {
  const file = CpiCalendarFile.parse(load("cpi-calendar.json"));
  test("one entry per covered currency; each has dates or a reason", () => {
    expect(file.calendar.map((r) => r.currency).sort()).toEqual(ALL);
    for (const r of file.calendar) if (!r.releases.length) expect(r.note, r.currency).toBeTruthy();
  });
});
