import { describe, expect, test } from "vitest";
import { forwardPoints, forwardsForPair, pipMultiplier, tenorDays, theoreticalForward, yearFraction } from "./forwards";

// Expected values were computed independently (Python) from F = S × (1 + i_q·t)/(1 + i_b·t), t = days/360.
const AS_OF = "2026-12-22";
const RATES = { USD: 4.125, BRL: 13.75, EUR: 2.75, JPY: 1.25 };

describe("tenor day counts (ACT/360 uses actual days)", () => {
  test("3M and 12M from 2026-12-22", () => {
    expect(tenorDays(AS_OF, 3)).toBe(90);
    expect(tenorDays(AS_OF, 12)).toBe(365);
    expect(yearFraction(90)).toBeCloseTo(0.25, 12);
  });
});

describe("USD/XXX pair: USD/BRL (base USD, quote BRL)", () => {
  const f = forwardsForPair("USD/BRL", 5.6691, RATES, AS_OF);
  test("outrights", () => {
    expect(f["3m"].outright).toBeCloseTo(5.8041203217, 9);
    expect(f["12m"].outright).toBeCloseTo(6.2001205319, 9);
  });
  test("points use ×10,000", () => {
    expect(f["3m"].points).toBeCloseTo(1350.203217, 5);
    expect(f["12m"].points).toBeCloseTo(5310.205319, 5);
  });
  test("higher-yielding quote currency → forward above spot (BRL trades at a forward discount)", () => {
    expect(f["3m"].outright).toBeGreaterThan(5.6691);
  });
});

describe("XXX/USD pair: EUR/USD (base EUR, quote USD)", () => {
  const f = forwardsForPair("EUR/USD", 1.0693, RATES, AS_OF);
  test("outrights and points", () => {
    expect(f["3m"].outright).toBeCloseTo(1.0729506207, 9);
    expect(f["3m"].points).toBeCloseTo(36.506207, 5);
    expect(f["12m"].outright).toBeCloseTo(1.0838027176, 9);
    expect(f["12m"].points).toBeCloseTo(145.027176, 5);
  });
  test("USD yields more than EUR → EUR at a forward premium (F > S)", () => {
    expect(f["12m"].outright).toBeGreaterThan(1.0693);
  });
});

describe("JPY pair: USD/JPY (pip multiplier 100)", () => {
  const f = forwardsForPair("USD/JPY", 161.67, RATES, AS_OF);
  test("pip multiplier", () => {
    expect(pipMultiplier("USD/JPY")).toBe(100);
    expect(pipMultiplier("EUR/USD")).toBe(10_000);
    expect(pipMultiplier("USD/BRL")).toBe(10_000);
  });
  test("outrights and points", () => {
    expect(f["3m"].outright).toBeCloseTo(160.5198577173, 8);
    expect(f["3m"].points).toBeCloseTo(-115.014228, 4);
    expect(f["12m"].outright).toBeCloseTo(157.146613008, 8);
    expect(f["12m"].points).toBeCloseTo(-452.338699, 4);
  });
  test("JPY yields less than USD → USD/JPY forward below spot (negative points)", () => {
    expect(f["3m"].points).toBeLessThan(0);
  });
});

describe("edge cases", () => {
  test("equal rates → forward equals spot, zero points", () => {
    const fwd = theoreticalForward(1.25, 3, 3, 1);
    expect(fwd).toBeCloseTo(1.25, 12);
    expect(forwardPoints(1.25, fwd, "GBP/USD")).toBeCloseTo(0, 9);
  });
  test("missing rate throws instead of inventing a number", () => {
    expect(() => forwardsForPair("USD/TWD", 33, { USD: 4 }, AS_OF)).toThrow();
  });
});
