import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { calcForward, calculatorPairs, daysTo, parseNumber, parseRate, parseSpot, plain, tenorDate } from "./calculator";
import { Snapshot } from "./schema";

const snap = Snapshot.parse(JSON.parse(readFileSync(join(__dirname, "..", "data", "snapshot.json"), "utf8")));
const pairs = calculatorPairs(snap);

describe("forward calculator", () => {
  test("covers every pair on the site", () => {
    expect(pairs.map((p) => p.code).sort()).toEqual(snap.currencies.filter((c) => c.pair).map((c) => c.code).sort());
  });

  test("with nothing changed, it gives exactly the country panel's forwards", () => {
    for (const p of pairs) {
      const fw = snap.currencies.find((c) => c.code === p.code)!.forwards;
      for (const [months, q] of [[3, fw["3m"]], [12, fw["12m"]]] as const) {
        if (!q) continue;
        const days = daysTo(p.from, tenorDate(p.from, months));
        expect(days, p.pair).toBe(q.days);
        const r = calcForward({ spot: p.spot.v!, basePct: p.baseRate.v!, quotePct: p.quoteRate.v!, days: days!, pip: p.pip });
        expect(Number(r.outright.toPrecision(6)), `${p.pair} ${months}M`).toBe(q.outright);
        expect(r.points, `${p.pair} ${months}M points`).toBeCloseTo(q.points, 2);
      }
    }
  });

  // 100 × (1 + 10% × ½) ÷ (1 + 4% × ½) = 105 ÷ 1.02 = 102.941176…
  test("hand-worked example", () => {
    const r = calcForward({ spot: 100, basePct: 4, quotePct: 10, days: 180, pip: 0.01 });
    expect(r.outright).toBeCloseTo(102.941176, 6);
    expect(r.points).toBeCloseTo(294.1176, 3);
    expect(r.premiumPct).toBeCloseTo(2.941176, 5);
    expect(r.annualPct).toBeCloseTo(5.882353, 5);
  });

  test("break-even: at the forward, holding either currency earns the same", () => {
    const x = { spot: 5.65, basePct: 4.125, quotePct: 13.75, days: 90, pip: 0.0001 };
    const f = calcForward(x).outright;
    const usdHeld = 1 + (0.04125 * 90) / 360;
    const viaBrl = (reaisPerDollarLater: number) => (x.spot * (1 + (0.1375 * 90) / 360)) / reaisPerDollarLater;
    expect(viaBrl(f)).toBeCloseTo(usdHeld, 12);
    expect(viaBrl(f * 0.99)).toBeGreaterThan(usdHeld); // USD/BRL ends lower: BRL was the better hold
    expect(viaBrl(f * 1.01)).toBeLessThan(usdHeld);
  });

  test("raising the quote rate lifts the forward; raising the base rate lowers it", () => {
    const x = { spot: 1.07, basePct: 2.75, quotePct: 4.125, days: 90, pip: 0.0001 };
    const f = calcForward(x).outright;
    expect(calcForward({ ...x, quotePct: 4.375 }).outright).toBeGreaterThan(f);
    expect(calcForward({ ...x, basePct: 3 }).outright).toBeLessThan(f);
  });

  test("equal rates: no forward points; a 365-day year shrinks that side's interest", () => {
    const x = { spot: 1.27, basePct: 4, quotePct: 4, days: 90, pip: 0.0001 };
    expect(calcForward(x).points).toBeCloseTo(0, 9);
    expect(calcForward({ ...x, baseBasis: 365 }).outright).toBeCloseTo((1.27 * 1.01) / (1 + (0.04 * 90) / 365), 12);
  });
});

describe("what people type", () => {
  test.each([["5.65", 5.65], ["18,425.7", 18425.7], ["1,030", 1030], [" 4.25% ", 4.25], ["-0.5", -0.5], ["\u22120.5", -0.5], [".5", 0.5], ["7.", 7]])("%s is read as %d", (s, v) => expect(parseNumber(s)).toBe(v));
  test.each(["", "abc", "5,65", "1,2,3", "1e5", "-", ".", "4.25 pct", "1.2.3"])("%s is rejected", (s) => expect(parseNumber(s)).toBeNull());
  test("spot must be above zero; rates stay in a sensible range", () => {
    expect([parseSpot("0"), parseSpot("-1"), parseSpot("1.2")]).toEqual([null, null, 1.2]);
    expect([parseRate("-11"), parseRate("201"), parseRate("-0.75"), parseRate("36")]).toEqual([null, null, -0.75, 36]);
  });
  test("dates: tomorrow to one year out", () => {
    expect(daysTo("2026-12-23", "2027-03-23")).toBe(90);
    expect(daysTo("2026-12-23", "2027-12-23")).toBe(365);
    for (const bad of ["2026-12-23", "2026-01-01", "2027-12-24", "", "soon"]) expect(daysTo("2026-12-23", bad)).toBeNull();
  });
  test("every starting number survives a trip through the input box", () => {
    for (const p of pairs) {
      if (p.spot.v !== null) expect(parseSpot(plain(p.spot.v)), p.pair).toBe(p.spot.v);
      for (const r of [p.baseRate, p.quoteRate]) if (r.v !== null) expect(parseRate(plain(r.v)), p.pair).toBe(r.v);
    }
  });
});
