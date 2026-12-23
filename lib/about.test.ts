import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { forwardLine, sourceGroups, sourceUses, workedExample } from "./about";
import { forwardPoints, theoreticalForward, yearFraction } from "./forwards";
import { type DataPoint, Snapshot } from "./schema";

const snap = Snapshot.parse(JSON.parse(readFileSync(join(__dirname, "..", "data", "snapshot.json"), "utf8")));
const point = (source: string, value: number | null = 1): DataPoint => ({ value, as_of: value === null ? null : "2026-12-23", source, stale: false, ...(value === null ? { missing_reason: "none" } : {}) });

describe("About page forwards", () => {
  test("the inputs shown really produce the forwards shown, for every pair", () => {
    for (const c of snap.currencies) {
      const l = forwardLine(snap, c.code);
      if (!l) continue;
      for (const q of [l.m3, l.m12]) {
        const f = theoreticalForward(l.spot, l.basePct, l.quotePct, yearFraction(q.days));
        expect(Math.abs(f / q.outright - 1), `${l.pair} outright`).toBeLessThan(1e-5);
        expect(Math.abs(forwardPoints(l.spot, f, l.pip) - q.points), `${l.pair} points`).toBeLessThan(Math.max(0.1, Math.abs(q.points) * 1e-3));
        // "The currency with the higher rate is always weaker in the forward than at spot."
        // (Skipped when the two rates are equal: then only rounding separates forward and spot.)
        if (l.quotePct !== l.basePct) expect(Math.sign(q.outright - l.spot), `${l.pair} direction`).toBe(Math.sign(l.quotePct - l.basePct));
      }
    }
  });
  test("a missing input hides the example instead of breaking the page", () => {
    const none: Snapshot = { ...snap, currencies: snap.currencies.map((c) => ({ ...c, spot: { ...c.spot, value: null } })) };
    expect(workedExample(none)).toBeNull();
    expect(forwardLine(snap, "USD")).toBeNull();
  });
});

describe("About page sources", () => {
  test("every currency is either credited to a source or listed as missing", () => {
    for (const g of sourceGroups(snap)) {
      const na = snap.currencies.length - g.uses.reduce((n, u) => n + u.codes.length, 0) - g.missing.length;
      expect(na, g.label).toBeGreaterThanOrEqual(0);
      expect(na, g.label).toBeLessThanOrEqual(1); // USD spot and Singapore's policy rate don't apply
      for (const u of g.uses) expect(u.codes.length, u.name).toBeGreaterThan(0);
    }
  });
  test("an unknown source is listed under its own name, never dropped", () => {
    const uses = sourceUses([{ code: "CLP", bank: "BCCh", point: point("Some new source") }, { code: "EUR", bank: "ECB", point: point("ECB euro reference rates") }, { code: "XXX", bank: "X", point: point("—", null) }], "spot");
    expect(uses.map((u) => u.name).sort()).toEqual(["European Central Bank reference rates", "Some new source"]);
  });
  test("central banks that publish directly are named one by one", () => {
    const uses = sourceUses([{ code: "GBP", bank: "BoE", point: point("Bank of England database") }, { code: "JPY", bank: "BoJ", point: point("BIS central bank policy rates") }], "policy");
    expect(uses.find((u) => u.members)?.members?.map((m) => m.name)).toEqual(["BoE"]);
  });
});
