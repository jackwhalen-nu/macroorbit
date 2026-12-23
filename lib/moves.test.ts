import { describe, expect, test } from "vitest";
import { computeMoves, currencyMovePct, pairQuoteFromXxxPerUsd, type History } from "./moves";

describe("sign convention: positive = currency strengthened vs USD", () => {
  test("USD/XXX rising quote (USD/BRL 5.00 → 5.50) is a NEGATIVE move", () => {
    const mv = currencyMovePct(5.5, 5.0, "USD/XXX");
    expect(mv).toBeLessThan(0);
    expect(mv).toBeCloseTo((5.0 / 5.5 - 1) * 100, 10); // −9.0909%
  });
  test("USD/XXX falling quote (USD/JPY 160 → 150) is a POSITIVE move", () => {
    expect(currencyMovePct(150, 160, "USD/XXX")).toBeCloseTo((160 / 150 - 1) * 100, 10); // +6.667%
  });
  test("XXX/USD rising quote (EUR/USD 1.00 → 1.10) is a POSITIVE move", () => {
    expect(currencyMovePct(1.1, 1.0, "XXX/USD")).toBeCloseTo(10, 10);
  });
  test("XXX/USD falling quote (GBP/USD 1.30 → 1.25) is a NEGATIVE move", () => {
    expect(currencyMovePct(1.25, 1.3, "XXX/USD")).toBeCloseTo((1.25 / 1.3 - 1) * 100, 10);
  });
  test("both styles agree for the same economic move", () => {
    // 1 EUR goes from 1.00 to 1.10 USD. As EUR/USD: 1.00 → 1.10. As "USD/EUR": 1.00 → 0.90909.
    const asXxxUsd = currencyMovePct(1.1, 1.0, "XXX/USD");
    const asUsdXxx = currencyMovePct(1 / 1.1, 1.0, "USD/XXX");
    expect(asUsdXxx).toBeCloseTo(asXxxUsd, 10);
  });
  test("no change → 0", () => {
    expect(currencyMovePct(7.1, 7.1, "USD/XXX")).toBe(0);
  });
  test("rejects non-positive quotes", () => {
    expect(() => currencyMovePct(0, 1, "USD/XXX")).toThrow();
  });
});

describe("quote conversion", () => {
  test("XXX per USD → pair as quoted", () => {
    expect(pairQuoteFromXxxPerUsd(5.67, "USD/XXX")).toBe(5.67);
    expect(pairQuoteFromXxxPerUsd(0.8, "XXX/USD")).toBeCloseTo(1.25, 12); // 0.8 GBP per USD → GBP/USD 1.25
  });
});

describe("computeMoves windows", () => {
  const h: History = [
    ["2025-12-30", 5.0],
    ["2025-12-31", 5.1], // YTD base (last obs of prior year)
    ["2026-11-20", 5.3],
    ["2026-11-23", 5.2], // 1M base for 2026-12-23 is the last obs on/before 2026-11-23
    ["2026-12-22", 5.25], // 1D base
    ["2026-12-23", 5.4],
  ];
  const m = computeMoves(h, "USD/XXX");
  test("1D uses the previous observation", () => {
    expect(m.from["1d"]).toBe("2026-12-22");
    expect(m["1d"]).toBeCloseTo((5.25 / 5.4 - 1) * 100, 10);
  });
  test("1M uses the last observation on or before one month earlier", () => {
    expect(m.from["1m"]).toBe("2026-11-23");
    expect(m["1m"]).toBeCloseTo((5.2 / 5.4 - 1) * 100, 10);
  });
  test("YTD uses the last observation of the previous year", () => {
    expect(m.from.ytd).toBe("2025-12-31");
    expect(m.ytd).toBeCloseTo((5.1 / 5.4 - 1) * 100, 10);
  });
  test("too little history → nulls, never made-up numbers", () => {
    expect(computeMoves([["2026-12-23", 5]], "USD/XXX")["1d"]).toBeNull();
  });
});
