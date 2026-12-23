import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { Snapshot } from "./schema";

const path = join(__dirname, "..", "data", "snapshot.json");

describe.runIf(existsSync(path))("data/snapshot.json", () => {
  const snap = Snapshot.parse(JSON.parse(readFileSync(path, "utf8")));
  const fields = ["spot", "policy_rate", "cpi_yoy", "inflation_vs_target", "real_rate", "carry_vs_usd", "gdp_growth", "current_account_pct_gdp", "yield_10y"] as const;

  test("passes the zod schema and covers all 30 currencies", () => {
    expect(snap.currencies).toHaveLength(30);
  });

  test("every number has a source and an as-of date; every gap has a reason", () => {
    for (const c of snap.currencies)
      for (const f of fields) {
        const p = c[f];
        if (p.value !== null) {
          expect(p.as_of, `${c.code}.${f}`).toBeTruthy();
          expect(p.source, `${c.code}.${f}`).not.toBe("—");
        } else expect(p.missing_reason, `${c.code}.${f}`).toBeTruthy();
      }
  });

  test("USD is the base: no spot, no moves, no forwards; carry vs itself is 0", () => {
    const usd = snap.currencies.find((c) => c.code === "USD")!;
    expect(usd.spot.not_applicable).toBe(true);
    expect(usd.moves_pct["1d"]).toBeNull();
    expect(usd.forwards.not_applicable).toBe(true);
    if (usd.carry_vs_usd.value !== null) expect(usd.carry_vs_usd.value).toBe(0);
  });

  test("Singapore has no policy rate (exchange-rate regime), so no carry or forwards", () => {
    const sgd = snap.currencies.find((c) => c.code === "SGD")!;
    expect(sgd.policy_rate.not_applicable).toBe(true);
    expect(sgd.carry_vs_usd.value).toBeNull();
    expect(sgd.forwards["3m"]).toBeNull();
  });

  test("history is ascending and ends at the spot date", () => {
    for (const c of snap.currencies) {
      if (!c.history_1y.length) continue;
      const dates = c.history_1y.map(([d]) => d);
      expect([...dates].sort(), c.code).toEqual(dates);
      expect(dates[dates.length - 1], c.code).toBe(c.spot.as_of);
    }
  });
});
