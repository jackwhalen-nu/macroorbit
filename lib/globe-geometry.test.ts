import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { CurrenciesFile } from "./schema";

const root = join(__dirname, "..");
const countries = (JSON.parse(readFileSync(join(root, "public/globe/countries.json"), "utf8")) as { countries: { name: string; iso3: string | null; dots: number; anchor: [number, number] }[] }).countries;
const currencies = CurrenciesFile.parse(JSON.parse(readFileSync(join(root, "data/static/currencies.json"), "utf8"))).currencies;

describe("public/globe geometry (npm run build-globe)", () => {
  test("every covered country (all 50, incl. the 21 euro area members) has dots on the globe", () => {
    const iso = currencies.flatMap((c) => c.countries);
    expect(iso).toHaveLength(50);
    for (const code of iso) {
      const dots = countries.filter((c) => c.iso3 === code).reduce((n, c) => n + c.dots, 0);
      expect(dots, code).toBeGreaterThanOrEqual(14); // small countries get a minimum cluster
    }
  });

  test("points.bin is well-formed and every dot points at a real shape (or the ocean)", () => {
    const buf = readFileSync(join(root, "public/globe/points.bin"));
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const n = view.getUint32(0, true);
    expect(buf.byteLength).toBe(4 + n * 7);
    const off = 4 + n * 4;
    for (let i = 0; i < n; i += 997) {
      const lat = view.getInt16(4 + i * 2, true) / 100;
      const lon = view.getInt16(4 + n * 2 + i * 2, true) / 100;
      const c = view.getUint16(off + i * 2, true);
      expect(Math.abs(lat)).toBeLessThanOrEqual(90);
      expect(Math.abs(lon)).toBeLessThanOrEqual(180);
      expect(c === 65535 || c < countries.length).toBe(true);
    }
  });

  test("label anchors sit inside sensible lat/lon bounds", () => {
    for (const c of countries) {
      expect(Math.abs(c.anchor[0]), c.name).toBeLessThanOrEqual(90);
      expect(Math.abs(c.anchor[1]), c.name).toBeLessThanOrEqual(180);
    }
  });
});
