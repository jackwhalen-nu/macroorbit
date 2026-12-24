import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { type GCurrency, type GlobeData, toGlobeData } from "./globe-data";
import { overlayValue } from "./overlays";
import { currenciesOn, hasPast, pastDates, weekLater, yearOfValues } from "./past";
import { Snapshot } from "./schema";

const real = toGlobeData(Snapshot.parse(JSON.parse(readFileSync("data/snapshot.json", "utf8"))));
const by = (cs: GCurrency[], code: string) => cs.find((c) => c.code === code)!;

/** USD plus two made-up currencies, with a short, easy-to-check history. */
const days = (start: string, values: number[]) => ({ start, days: values.map((_, i) => i), values });
function sample(): GlobeData {
  const base = by(real.currencies, "BRL");
  const usd = by(real.currencies, "USD");
  const make = (code: string, pair: string, extra: Partial<GCurrency>): GCurrency => ({ ...base, code, pair, ...extra });
  const rate = (v: number) => ({ ...base.policy, v, asOf: "2026-06-05", stale: undefined });
  const none = { start: null, days: [], values: [] };
  return {
    ...real,
    asOfDate: "2026-06-05",
    currencies: [
      { ...usd, policy: rate(4), past: { prior: none, yearEnds: {}, rates: [["2025-06-05", 3], ["2026-06-03", 4]] } },
      make("AAA", "USD/AAA", {
        spot: { v: 8, asOf: "2026-06-05" },
        history: days("2026-06-01", [10, 10, 5, 8, 8]),
        policy: rate(12),
        past: { prior: days("2026-05-01", [20]), yearEnds: { "2025": 16 }, rates: [["2026-06-02", 10], ["2026-06-04", 12]] },
      }),
      make("BBB", "BBB/USD", {
        spot: { v: 1.1, asOf: "2026-06-05" },
        history: days("2026-06-01", [1, 1.25, 1.1, 1.1, 1.1]),
        policy: { ...rate(2), asOf: "2026-06-03", stale: "not updated" },
        past: { prior: none, yearEnds: {}, rates: [["2025-06-05", 2]] },
      }),
    ],
  };
}

describe("a past date, on a small made-up example", () => {
  const data = sample();
  const on = (d: string) => currenciesOn(data, d);

  test("exchange-rate moves use that day's rate and keep the sign rule (plus = the currency got stronger)", () => {
    const a = by(on("2026-06-03"), "AAA");
    expect(a.spot).toMatchObject({ v: 5, asOf: "2026-06-03" });
    expect(a.moves["1d"]).toBe(100); // USD/AAA 10 → 5: AAA doubled in value
    expect(a.moves["1m"]).toBe(300); // from 20 on May 1, saved from before the year
    expect(a.moves.ytd).toBe(220); // from the saved year-end quote, 16
    expect(by(on("2026-06-02"), "BBB").moves["1d"]).toBe(25); // BBB/USD 1 → 1.25
  });

  test("a rate counts from the day it took effect, and carry uses both countries' rates that day", () => {
    expect(by(on("2026-06-02"), "AAA").policy).toMatchObject({ v: 10, asOf: "2026-06-02" });
    expect(by(on("2026-06-02"), "AAA").carry.v).toBe(7); // 10 − 3
    expect(by(on("2026-06-03"), "AAA").carry.v).toBe(6); // 10 − 4: the US moved
    expect(by(on("2026-06-04"), "AAA").carry.v).toBe(8); // 12 − 4
  });

  test("gaps are 'no data' with a reason, never a guess", () => {
    const early = by(on("2026-06-01"), "AAA");
    expect(early.policy.v).toBeNull();
    expect(early.policy.missing).toBeTruthy();
    expect(early.carry.v).toBeNull();
    const b = by(on("2026-06-02"), "BBB");
    expect(b.moves.ytd).toBeNull(); // no year-end quote on file
    expect(overlayValue(b, "currency_move", "ytd").missing).toBeTruthy();
    expect(by(on("2026-05-20"), "AAA").spot.v).toBeNull(); // the last quote is 19 days old
  });

  test("after a source stops, its last value stays, labelled stale", () => {
    expect(by(on("2026-06-03"), "BBB").policy.stale).toBeUndefined();
    expect(by(on("2026-06-05"), "BBB").policy).toMatchObject({ v: 2, asOf: "2026-06-03", stale: "not updated" });
    expect(by(on("2026-06-05"), "BBB").carry.stale).toBe("not updated");
  });

  test("play moves about a week at a time and stops on the last day", () => {
    const d = ["2026-06-01", "2026-06-02", "2026-06-08", "2026-06-10"];
    expect(weekLater(d, 0)).toBe(2);
    expect(weekLater(d, 1)).toBe(3);
    expect(weekLater(d, 2)).toBe(3);
  });
});

describe("a past date, on the real snapshot", () => {
  const dates = pastDates(real);

  test("covers about a year of trading days, in order", () => {
    expect(dates.length).toBeGreaterThan(230);
    expect(dates.length).toBeLessThan(270);
    expect([...dates].sort()).toEqual(dates);
  });

  test("today, rebuilt from the history, equals the live numbers", () => {
    const now = currenciesOn(real, real.asOfDate);
    const us = by(real.currencies, "USD").policy;
    for (const [i, live] of real.currencies.entries()) {
      const c = now[i];
      expect(c.spot.v, `${live.code} spot`).toBe(live.spot.v);
      for (const w of ["1d", "1m", "ytd"] as const) expect(c.moves[w], `${live.code} ${w}`).toBe(live.moves[w]);
      // A rate already announced for a later date is shown live, but hasn't taken effect yet.
      if (live.policy.v === null || live.policy.effectiveFrom) continue;
      expect(c.policy.v, `${live.code} rate`).toBe(live.policy.v);
      if (!us.effectiveFrom) expect(c.carry.v, `${live.code} carry`).toBe(live.carry.v);
    }
  });

  test("every number on a past date is no newer than that date, and every gap has a reason", () => {
    for (const d of dates.filter((_, i) => i % 20 === 0))
      for (const c of currenciesOn(real, d))
        for (const o of ["policy_rate", "carry_vs_usd", "currency_move"] as const) {
          const v = overlayValue(c, o, "1m");
          if (v.v === null) expect(v.missing, `${c.code} ${o} on ${d}`).toBeTruthy();
          else if (v.asOf) expect(v.asOf <= d, `${c.code} ${o} on ${d}: ${v.asOf}`).toBe(true);
        }
  });

  test("the color scale covers the whole year, for the overlays that have a past", () => {
    expect(yearOfValues(real, "policy_rate", "1d").length).toBeGreaterThan(50 * 15);
    expect(hasPast("policy_rate")).toBe(true);
    expect(hasPast("yield_10y")).toBe(false);
  });
});
