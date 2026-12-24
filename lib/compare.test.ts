import { describe, expect, it } from "vitest";
import snapshotJson from "../data/snapshot.json";
import { compareTable, crossRate, crossUnit, peerOf, performance, quarterTicks, readPair, takeaways, usdValue } from "./compare";
import { type GCurrency, toGlobeData } from "./globe-data";
import { Snapshot } from "./schema";

const data = toGlobeData(Snapshot.parse(snapshotJson));
const all = data.currencies;
const get = (code: string) => all.find((c) => c.code === code)!;
const pairs = all.flatMap((a) => all.filter((b) => b.code !== a.code).map((b) => [a, b] as const));

/** A made-up currency, so the arithmetic can be checked by hand whatever today's data says. */
const fake = (code: string, pair: string | null, spot: number | null, rate: number | null, history: [string, number][] = []): GCurrency => ({
  ...get("BRL"),
  code,
  pair,
  spot: { v: spot, asOf: spot === null ? null : "2026-01-05" },
  policy: { ...get("BRL").policy, v: rate, stale: undefined },
  realRate: { v: rate === null ? null : rate - 3, asOf: "2026-01-05" },
  history: { start: history[0]?.[0] ?? null, days: history.map(([d]) => (Date.parse(d) - Date.parse(history[0][0])) / 86_400_000), values: history.map(([, v]) => v) },
});
const usd = fake("USD", null, null, 4);
const aaa = fake("AAA", "USD/AAA", 5, 10, [["2025-01-02", 4], ["2025-07-01", 5], ["2026-01-05", 5]]);
const bbb = fake("BBB", "BBB/USD", 1.25, 2, [["2025-01-03", 1], ["2025-12-31", 1.25]]);

describe("the rate between two currencies", () => {
  it("goes through the dollar, whichever way each pair is quoted", () => {
    expect(usdValue("USD/AAA", 5)).toBe(0.2);
    expect(usdValue("BBB/USD", 1.25)).toBe(1.25);
    expect(crossRate(aaa, bbb)!.rate).toBeCloseTo(0.16, 12); // $0.20 ÷ $1.25
    expect(crossRate(bbb, aaa)!.rate).toBeCloseTo(6.25, 12);
    expect(crossRate(bbb, usd)!.rate).toBe(1.25);
    expect(crossRate(usd, aaa)!.rate).toBeCloseTo(5, 12);
  });

  it("prices the forward from the two policy rates", () => {
    const f = crossRate(bbb, aaa)!.forwards!["12m"]; // 365 days; hold BBB at 2%, AAA at 10%
    expect(f.days).toBe(365);
    expect(f.rate).toBeCloseTo((6.25 * (1 + (0.1 * 365) / 360)) / (1 + (0.02 * 365) / 360), 10);
    expect(f.gapPct).toBeGreaterThan(0); // the lower-rate currency is worth more in the forward
  });

  it("matches the country panel's forward against the dollar for every currency", () => {
    for (const c of all) {
      if (!c.pair || !c.forwards.m3 || !c.forwards.m12) continue;
      const [a, b] = c.pair.split("/").map(get);
      const x = crossRate(a, b)!;
      expect(x.rate / c.spot.v!).toBeCloseTo(1, 10);
      // The snapshot stores spots and forwards to 6 significant digits, so allow for that rounding.
      expect(Math.abs(x.forwards!["3m"].rate / c.forwards.m3.outright - 1)).toBeLessThan(2e-5);
      expect(Math.abs(x.forwards!["12m"].rate / c.forwards.m12.outright - 1)).toBeLessThan(2e-5);
    }
  });

  it("is the same story from both sides, for every pair", () => {
    for (const [a, b] of pairs) {
      const [x, y] = [crossRate(a, b), crossRate(b, a)];
      expect(x === null).toBe(y === null);
      if (!x || !y) continue;
      expect(x.rate * y.rate).toBeCloseTo(1, 10);
      expect(x.asOf).toBe(y.asOf);
      if (x.forwards) expect(x.forwards["12m"].rate * y.forwards!["12m"].rate).toBeCloseTo(1, 10);
    }
  });

  it("has no forward without both policy rates, and no rate without both spots", () => {
    expect(crossRate(fake("CCC", "USD/CCC", 2, null), aaa)!.forwards).toBeNull();
    expect(crossRate(fake("CCC", "USD/CCC", null, 3), aaa)).toBeNull();
  });

  it("shows small rates per 100 or 1,000 units", () => {
    expect([3.5, 0.16, 0.0062, 0.00075, 0.000054].map(crossUnit)).toEqual([1, 1, 100, 1_000, 10_000]);
  });
});

describe("the past year", () => {
  it("measures both from the same day, up to the last day both have", () => {
    const p = performance(aaa, bbb)!;
    expect([p.start, p.end]).toEqual(["2025-01-03", "2025-12-31"]);
    expect(p.tracks.map((t) => t.code)).toEqual(["AAA", "BBB"]);
    expect(p.tracks[0].points).toEqual([["2025-01-03", 0], ["2025-07-01", expect.closeTo(-20, 10)]]); // 4 → 5 per dollar
    expect(p.tracks[1].points.at(-1)).toEqual(["2025-12-31", expect.closeTo(25, 10)]);
    expect(p.aVsB).toBeCloseTo((0.8 / 1.25 - 1) * 100, 10);
  });

  it("draws one line when the other currency is the dollar", () => {
    const p = performance(usd, bbb)!;
    expect(p.tracks.map((t) => t.code)).toEqual(["BBB"]);
    expect(p.aVsB).toBeCloseTo(-20, 10);
  });

  it("marks the start and then every three months", () => {
    expect(quarterTicks("2025-12-23", "2026-12-23")).toEqual(["2025-12-23", "2026-03-23", "2026-06-23", "2026-09-23", "2026-12-23"]);
  });
});

describe("the side-by-side table", () => {
  it("has the same rows for every pair, with nothing blank or broken", () => {
    const shape = compareTable(get("BRL"), get("MXN"), data.asOfDate).flatMap((s) => s.rows.map((r) => r.label));
    for (const [a, b] of pairs) {
      const rows = compareTable(a, b, data.asOfDate).flatMap((s) => s.rows);
      expect(rows.map((r) => r.label)).toEqual(shape);
      for (const r of rows)
        for (const text of [r.a.value, r.b.value, r.a.sub ?? "ok", r.b.sub ?? "ok", r.gap ?? "ok"]) {
          expect(text.trim()).not.toBe("");
          expect(text).not.toMatch(/NaN|undefined|null|Infinity/);
        }
    }
  });

  it("splits a rate decision into the move and its date", () => {
    const with_ = (policy: Partial<GCurrency["policy"]>) => compareTable({ ...aaa, policy: { ...aaa.policy, ...policy } }, bbb, "2026-01-06")[0].rows.find((r) => r.label === "Last decision")!.a;
    const hike = { date: "2025-12-17", bp: 25, direction: "hike" as const };
    expect(with_({ lastDecision: { date: "2025-12-17", direction: "hike" }, lastChange: hike })).toMatchObject({ value: "Hike", sub: "+25 bp, Dec 17, 2025" });
    expect(with_({ lastDecision: { date: "2026-01-02", direction: "hold" }, lastChange: hike })).toMatchObject({ value: "Hold", sub: "Jan 2, 2026" });
    expect(with_({ lastDecision: null, lastChange: hike })).toMatchObject({ value: "Hike", sub: "+25 bp, Dec 17, 2025 (last change)" });
  });

  it("subtracts the second currency from the first", () => {
    const rows = compareTable(fake("AAA", "USD/AAA", 5, 10), fake("BBB", "BBB/USD", 1.25, 2.5), data.asOfDate).flatMap((s) => s.rows);
    expect(rows.find((r) => r.label === "Policy rate")!.gap).toBe("+7.50 pp");
    expect(rows.find((r) => r.label === "Real policy rate")!.gap).toBe("+7.50 pp");
    expect(rows.find((r) => r.label === "Next meeting")!.gap).toBeNull();
  });
});

describe("the plain-English points", () => {
  const say = (a: GCurrency, b: GCurrency) => Object.fromEntries(takeaways(a, b, crossRate(a, b), performance(a, b)).map((t) => [t.title, t.text]));

  it("names the higher rate and the break-even from its side, whichever comes first", () => {
    for (const s of [say(aaa, bbb), say(bbb, aaa)]) {
      expect(s["Rate gap"]).toBe("AAA pays more: a 10.00% policy rate against 2.00% for BBB, a gap of 8.00 percentage points.");
      expect(s["Break-even"]).toContain("Borrow BBB and hold AAA for 12 months, and the extra interest is gone if 1 AAA falls from 0.1600 to 0.1482 BBB (−7.4%)");
    }
    expect(say(aaa, bbb)["Past year"]).toBe("AAA has lost 20.0% against the dollar and BBB has gained 25.0%. That means AAA has lost 36.0% against BBB.");
  });

  it("copes with equal rates and with no policy rate", () => {
    const same = say(aaa, { ...aaa, code: "DDD" });
    expect(same["Rate gap"]).toBe("Both policy rates are 10.00%, so neither currency pays more than the other.");
    expect(same["Break-even"]).toBeUndefined();
    const none = say(fake("CCC", "USD/CCC", 2, null), aaa);
    expect(none["Rate gap"]).toContain("CCC has no policy rate to compare");
    expect(none["Break-even"]).toBeUndefined();
  });

  it("points out when inflation reverses the order", () => {
    const s = say(aaa, { ...bbb, realRate: { v: 9, asOf: "2026-01-05" } });
    expect(s["After inflation"]).toBe("BBB’s real rate is 9.00%, against 7.00% for AAA. So AAA pays more, but BBB pays more once inflation is taken off.");
  });

  it("never reads as advice, for any pair", () => {
    for (const [a, b] of pairs) for (const t of Object.values(say(a, b))) expect(t).not.toMatch(/\b(buy|sell|should|recommend|attractive|cheap|NaN|undefined|null)\b/i);
  });
});

describe("the web address", () => {
  it("reads both currencies, or fills in a neighbour", () => {
    expect(readPair("brl", "ZAR", all)).toEqual(["BRL", "ZAR"]);
    expect(readPair("BRL", null, all)).toEqual(["BRL", "MXN"]);
    expect(readPair("MXN", "MXN", all)).toEqual(["MXN", "BRL"]);
    expect(readPair("nope", "TRY", all)).toEqual(["ZAR", "TRY"]);
    expect(readPair(null, null, all)).toEqual(["BRL", "MXN"]);
  });

  it("gives every currency an opponent other than itself", () => {
    for (const c of all) expect(peerOf(c.code, all)).not.toBe(c.code);
  });
});
