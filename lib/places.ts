/**
 * Every place the site covers has its own web address: /brazil, /germany, /euro-area. One page per
 * place is built (app/[country]), and the globe keeps the address in step with the open country.
 */
import type { GCurrency } from "./globe-data";

export const EURO_AREA = "Euro area";

export interface Shape {
  name: string;
  iso3: string | null;
  dots: number;
}

export interface Place {
  slug: string;
  name: string;
  code: string;
  pair: string | null;
}

/** "South Korea" → "south-korea". */
export function placeSlug(name: string): string {
  if (name === "United States of America") return "united-states";
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // accents
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** The main map shape of each country: some also have small islands as a separate shape. */
export function mainShapes(shapes: Shape[]): Map<string, number> {
  const main = new Map<string, number>();
  shapes.forEach((m, i) => {
    if (m.iso3 && (!main.has(m.iso3) || m.dots > shapes[main.get(m.iso3)!].dots)) main.set(m.iso3, i);
  });
  return main;
}

export function listPlaces(currencies: Pick<GCurrency, "code" | "pair" | "countries">[], shapes: Shape[]): Place[] {
  const main = mainShapes(shapes);
  return currencies.flatMap((c) => {
    const names = c.countries.filter((iso) => main.has(iso)).map((iso) => shapes[main.get(iso)!].name);
    if (c.code === "EUR") names.unshift(EURO_AREA);
    return names.map((name) => ({ slug: placeSlug(name), name, code: c.code, pair: c.pair }));
  });
}

export const pageTitle = (place: string | null) => (place ? `${place} · MacroOrbit` : "MacroOrbit");

/** Other names people may type, on top of the currency codes. */
const NICKNAMES: Record<string, string> = {
  us: "united-states",
  usa: "united-states",
  america: "united-states",
  "united-states-of-america": "united-states",
  uk: "united-kingdom",
  britain: "united-kingdom",
  "great-britain": "united-kingdom",
  eurozone: "euro-area",
  korea: "south-korea",
  turkiye: "turkey",
  "czech-republic": "czechia",
};

/** The place an address was probably meant for: "/Brazil", "/BRL" and "/brazil/" all mean Brazil. */
export function guessPlace(path: string, places: Pick<Place, "slug" | "code">[]): string | null {
  let typed = path;
  try {
    typed = decodeURIComponent(path);
  } catch {
    // a stray % sign: use the address as it is
  }
  const slug = placeSlug(typed);
  // A currency's first place is its main one (the euro's is the euro area).
  return places.find((p) => p.slug === slug)?.slug ?? places.find((p) => p.code.toLowerCase() === slug)?.slug ?? NICKNAMES[slug] ?? null;
}
