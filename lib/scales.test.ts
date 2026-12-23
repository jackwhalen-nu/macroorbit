import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { toGlobeData } from "./globe-data";
import { OVERLAYS, formatValue, hasValue, monthsBetween, overlayDef, overlayValue } from "./overlays";
import { buildScale, niceCeil, quantile } from "./scales";
import { Snapshot } from "./schema";
import { THEMES, THEME_IDS } from "./themes";

describe("quantile and nice caps", () => {
  test("linear quantile", () => {
    expect(quantile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(quantile([0, 10], 0.9)).toBeCloseTo(9, 10);
  });
  test("niceCeil steps", () => {
    expect(niceCeil(2.3)).toBe(2.5);
    expect(niceCeil(12.25)).toBe(13);
    expect(niceCeil(31.9)).toBe(35);
    expect(niceCeil(5)).toBe(5);
  });
});

describe("diverging scales are centred on 0 and capped", () => {
  const def = overlayDef("carry_vs_usd");
  const vals = [-4.1, -2, -1, 0.4, 1.4, 2.1, 3.1, 8.1, 9.6, 31.9].map((v, i) => ({ code: `C${i}`, v }));
  const s = buildScale(def, vals, "default");
  test("zero maps exactly to the neutral gray midpoint", () => {
    expect(s.color(0)).toBe(THEMES.default.div[3]);
  });
  test("domain is symmetric at the 90th percentile of |value|, rounded up", () => {
    expect(s.domain[0]).toBe(-s.domain[2]);
    expect(s.domain[2]).toBe(niceCeil(quantile(vals.map((x) => Math.abs(x.v)), 0.9)));
  });
  test("outliers clamp to the pole colour and are listed as beyond the scale", () => {
    expect(s.color(31.9)).toBe(s.color(s.domain[2]));
    expect(s.color(s.domain[2])).toBe(THEMES.default.div[6]);
    expect(s.beyond.map((b) => b.v)).toContain(31.9);
  });
  test("positive values take the positive pole, negative the negative pole", () => {
    expect(s.color(-100)).toBe(THEMES.default.div[0]);
    expect(s.color(100)).toBe(THEMES.default.div[6]);
  });
  test("inflation vs target is reversed: above target takes the negative pole", () => {
    const inf = buildScale(overlayDef("inflation_vs_target"), vals, "default");
    expect(inf.color(100)).toBe(THEMES.default.div[0]);
    expect(inf.color(-100)).toBe(THEMES.default.div[6]);
  });
});

describe("sequential scales", () => {
  const def = overlayDef("policy_rate");
  const vals = [0, 1, 2.75, 3, 4, 4.5, 5.5, 6.25, 12.25, 13.75, 36].map((v, i) => ({ code: `C${i}`, v }));
  const s = buildScale(def, vals, "ocean");
  test("starts at 0 and caps at the 90th percentile", () => {
    expect(s.domain[0]).toBe(0);
    expect(s.domain[1]).toBe(niceCeil(quantile(vals.map((x) => x.v), 0.9)));
    expect(s.color(0)).toBe(THEMES.ocean.seq[0]);
    expect(s.color(1000)).toBe(THEMES.ocean.seq[6]);
  });
  test("the top tick shows a + when values lie beyond the cap", () => {
    expect(s.ticks[2].label.endsWith("+")).toBe(true);
  });
});

describe("categorical policy direction", () => {
  for (const id of THEME_IDS) {
    test(`${id}: hike = positive pole, hold = neutral, cut = negative pole`, () => {
      const s = buildScale(overlayDef("policy_direction"), [], id);
      expect(s.categoryColor("hike")).toBe(THEMES[id].div[6]);
      expect(s.categoryColor("hold")).toBe(THEMES[id].div[3]);
      expect(s.categoryColor("cut")).toBe(THEMES[id].div[0]);
    });
  }
});

describe("formatting never relies on colour alone", () => {
  test("signed values carry + / − and units", () => {
    expect(formatValue(2.125, overlayDef("carry_vs_usd"))).toBe("+2.13 pp");
    expect(formatValue(-1.28, overlayDef("real_rate"))).toBe("\u22121.28%");
    expect(formatValue(4.125, overlayDef("policy_rate"), 3)).toBe("4.125%");
  });
  test("months between dates", () => {
    expect(monthsBetween("2026-09-17", "2026-12-23")).toBe(3);
  });
});

// The Phase 2 "done when": colours match the snapshot values. This pins each overlay to the exact
// snapshot field it must read, for every currency.
const snapPath = join(__dirname, "..", "data", "snapshot.json");
describe.runIf(existsSync(snapPath))("overlay values come straight from data/snapshot.json", () => {
  const snap = Snapshot.parse(JSON.parse(readFileSync(snapPath, "utf8")));
  const g = toGlobeData(snap);
  const raw = new Map(snap.currencies.map((c) => [c.code, c]));
  test("numeric overlays", () => {
    for (const c of g.currencies) {
      const r = raw.get(c.code)!;
      expect(overlayValue(c, "policy_rate").v, c.code).toBe(r.policy_rate.value);
      expect(overlayValue(c, "real_rate").v, c.code).toBe(r.real_rate.value);
      expect(overlayValue(c, "carry_vs_usd").v, c.code).toBe(r.carry_vs_usd.value);
      expect(overlayValue(c, "inflation_vs_target").v, c.code).toBe(r.inflation_vs_target.value);
      expect(overlayValue(c, "yield_10y").v, c.code).toBe(r.yield_10y.value);
      expect(overlayValue(c, "current_account").v, c.code).toBe(r.current_account_pct_gdp.value);
      for (const w of ["1d", "1m", "ytd"] as const) expect(overlayValue(c, "currency_move", w).v, `${c.code} ${w}`).toBe(r.moves_pct[w]);
    }
  });
  test("policy direction uses the last decision (hold when the rate didn't move)", () => {
    for (const c of g.currencies) {
      const r = raw.get(c.code)!;
      const d = overlayValue(c, "policy_direction").direction;
      if (r.policy_rate.last_decision) expect(d, c.code).toBe(r.policy_rate.last_decision.direction);
    }
  });
  test("every overlay value is either a number/direction or carries a reason", () => {
    for (const o of OVERLAYS)
      for (const c of g.currencies) {
        const x = overlayValue(c, o.id);
        if (!hasValue(x)) expect(x.missing, `${c.code} ${o.id}`).toBeTruthy();
      }
  });
  test("each overlay's colour for a currency is the scale applied to its snapshot value", () => {
    for (const o of OVERLAYS.filter((x) => x.kind !== "categorical")) {
      const vals = g.currencies.map((c) => ({ code: c.code, v: overlayValue(c, o.id).v })).filter((x): x is { code: string; v: number } => x.v !== null);
      const s = buildScale(o, vals, "default");
      for (const x of vals) {
        const [lo, hi] = [s.domain[0], s.domain[s.domain.length - 1]];
        const clamped = Math.min(hi, Math.max(lo, x.v));
        expect(s.color(x.v), `${o.id} ${x.code}`).toBe(s.color(clamped));
      }
    }
  });
});
