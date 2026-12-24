import { describe, expect, it } from "vitest";
import snapshotJson from "../data/snapshot.json";
import globeJson from "../public/globe/countries.json";
import { guessPlace, listPlaces, mainShapes, pageTitle, placeSlug } from "./places";
import { Snapshot } from "./schema";

const currencies = Snapshot.parse(snapshotJson).currencies;
const shapes = globeJson.countries;
const places = listPlaces(currencies, shapes);
const slugs = places.map((p) => p.slug);

describe("country links", () => {
  it("gives every covered country, and the euro area, its own address", () => {
    expect(places).toHaveLength(currencies.flatMap((c) => c.countries).length + 1);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const s of slugs) expect(s).toMatch(/^[a-z]+(-[a-z]+)*$/);
    expect(slugs).toEqual(expect.arrayContaining(["brazil", "united-states", "united-kingdom", "south-korea", "germany", "euro-area"]));
  });

  it("never clashes with the site's other pages", () => {
    for (const page of ["about", "calculator", "compare", "overlays", "countries", "sources", "globe"]) expect(slugs).not.toContain(page);
  });

  it("has a page for every shape on the globe that can be clicked", () => {
    const main = mainShapes(shapes);
    const covered = new Set(currencies.flatMap((c) => c.countries));
    const clickable = shapes.filter((m) => m.iso3 && covered.has(m.iso3));
    expect(clickable.length).toBeGreaterThanOrEqual(places.length - 1);
    for (const m of clickable) expect(slugs).toContain(placeSlug(shapes[main.get(m.iso3!)!].name));
  });

  it("knows which currency each address belongs to", () => {
    const code = (slug: string) => places.find((p) => p.slug === slug)?.code;
    expect(code("brazil")).toBe("BRL");
    expect(code("germany")).toBe("EUR");
    expect(code("euro-area")).toBe("EUR");
    expect(code("united-states")).toBe("USD");
  });

  it("handles accents, spaces and dots in names", () => {
    expect(placeSlug("Türkiye")).toBe("turkiye");
    expect(placeSlug("Ashmore and Cartier Is.")).toBe("ashmore-and-cartier-is");
  });

  it("works out near misses, and leaves the rest alone", () => {
    const g = (path: string) => guessPlace(path, places);
    expect(g("/Brazil")).toBe("brazil");
    expect(g("/brazil/")).toBe("brazil");
    expect(g("/BRL")).toBe("brazil");
    expect(g("/eur")).toBe("euro-area");
    expect(g("/South%20Korea")).toBe("south-korea");
    expect(g("/T%C3%BCrkiye")).toBe("turkey");
    expect(g("/usa")).toBe("united-states");
    for (const bad of ["/argentina", "/", "/%", "/about", "/brazil/extra"]) expect(g(bad)).toBeNull();
  });

  it("only sends nicknames to pages that exist", () => {
    for (const n of ["us", "usa", "america", "united-states-of-america", "uk", "britain", "great-britain", "eurozone", "korea", "turkiye", "czech-republic"]) expect(slugs).toContain(guessPlace(`/${n}`, places));
  });

  it("names the browser tab after the country", () => {
    expect(pageTitle("Brazil")).toBe("Brazil · MacroOrbit");
    expect(pageTitle(null)).toBe("MacroOrbit");
  });
});
