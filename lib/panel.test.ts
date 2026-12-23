import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { toGlobeData } from "./globe-data";
import { fmtSpot } from "./format";
import { buildPanel, type PanelRow } from "./panel";
import { Snapshot } from "./schema";

const snapPath = join(__dirname, "..", "data", "snapshot.json");

// Phase 3 "done when": every covered country shows a complete panel.
describe.runIf(existsSync(snapPath))("country panel is complete for every covered currency", () => {
  const snap = Snapshot.parse(JSON.parse(readFileSync(snapPath, "utf8")));
  const g = toGlobeData(snap);
  const raw = new Map(snap.currencies.map((c) => [c.code, c]));
  const rowsOf = (m: ReturnType<typeof buildPanel>): PanelRow[] => [m.spot.level, ...m.spot.moves, ...m.rates, m.carry.differential, ...m.carry.forwards, ...m.macro, ...m.onDeck];

  for (const c of g.currencies) {
    test(`${c.code}: all eight sections, every row a value or a reason`, () => {
      const m = buildPanel(c, { place: c.name, today: snap.as_of_date });
      expect(m.header.code).toBe(c.code);
      expect(m.rates).toHaveLength(4);
      expect(m.carry.forwards).toHaveLength(2);
      expect(m.macro).toHaveLength(6);
      expect(m.onDeck).toHaveLength(2);
      expect(m.carry.label).toBe("Theoretical, from policy rates");
      for (const r of rowsOf(m)) {
        expect(r.value, `${c.code} ${r.label}`).toBeTruthy();
        if (r.missing) expect(r.sub, `${c.code} ${r.label} needs a reason`).toBeTruthy();
      }
    });

    test(`${c.code}: every shown number has a footer entry with source and as-of`, () => {
      const m = buildPanel(c, { place: c.name, today: snap.as_of_date });
      for (const r of [m.spot.level, m.rates[1], m.carry.differential, m.carry.forwards[0], m.macro[0], m.macro[3], m.macro[4], m.macro[5]]) {
        if (r.missing || !r.source) continue;
        expect(m.footer.some((f) => f.label === r.label && f.source && f.asOf), `${c.code} ${r.label}`).toBe(true);
      }
    });

    test(`${c.code}: panel numbers equal the snapshot`, () => {
      const r = raw.get(c.code)!;
      const m = buildPanel(c, { place: c.name, today: snap.as_of_date });
      expect(m.spot.history.length).toBe(r.history_1y.length);
      if (r.history_1y.length) expect(m.spot.history.at(-1)).toEqual(r.history_1y.at(-1));
      if (r.forwards["3m"]) expect(m.carry.forwards[0].value).toBe(fmtSpot(r.forwards["3m"].outright));
      if (r.spot.value !== null) expect(m.spot.level.value).toBe(fmtSpot(r.spot.value));
    });
  }

  test("USD: base currency — no spot, moves or forwards; carry vs itself is 0", () => {
    const usd = buildPanel(g.currencies.find((c) => c.code === "USD")!, { place: "United States", today: snap.as_of_date });
    expect(usd.spot.level.missing).toBe(true);
    expect(usd.spot.moves.every((x) => x.missing)).toBe(true);
    expect(usd.carry.forwards.every((x) => x.value === "n/a")).toBe(true);
    expect(usd.carry.differential.value).toBe("0.00 pp");
  });

  test("SGD: no policy rate (exchange-rate regime) explained, not blank", () => {
    const sgd = buildPanel(g.currencies.find((c) => c.code === "SGD")!, { place: "Singapore", today: snap.as_of_date });
    expect(sgd.rates[1].value).toBe("n/a");
    expect(sgd.rates[1].sub).toMatch(/exchange-rate/);
  });

  test("NDF currencies get the onshore/offshore note on forwards", () => {
    const brl = buildPanel(g.currencies.find((c) => c.code === "BRL")!, { place: "Brazil", today: snap.as_of_date });
    expect(brl.carry.note).toMatch(/NDF/);
  });

  test("AI summary: shown with its date, amber only after 7 days, honest when there is none", () => {
    const brl = g.currencies.find((c) => c.code === "BRL")!;
    const summary = {
      code: "BRL" as const, as_of: "2026-12-23", data_as_of: "2026-12-22", summary: "s", no_fresh_news: false, watch_next: "w", desk_view: "d",
      drivers: [{ text: "t", sources: [{ title: "x", url: "https://www.reuters.com/a" }] }],
    };
    const at = (day: string) => buildPanel(brl, { place: "Brazil", today: "2026-12-23", summary, nowMs: Date.parse(`${day}T12:00:00Z`) }).driving;
    expect(at("2026-12-30")).toMatchObject({ available: true, updated: "Dec 23, 2026", outdated: false, numbersFrom: "Dec 22, 2026", deskView: "d" });
    expect(at("2026-12-31")).toMatchObject({ outdated: true });
    expect(at("2026-12-23")).toMatchObject({ drivers: [{ sources: [{ site: "reuters.com" }] }] });
    expect(buildPanel(brl, { place: "Brazil", today: "2026-12-23" }).driving.available).toBe(false);
  });
});
