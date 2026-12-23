/**
 * npm run build-globe
 *
 * Builds the particle globe's geometry once from Natural Earth country shapes (public domain,
 * via the world-atlas package, 1:50m) and writes small binary files the site loads at runtime:
 *
 *   public/globe/points.bin     land dots on a 0.5° grid + sparse ocean dots, each tagged with
 *                               its country (layout below)
 *   public/globe/countries.json one entry per shape: name, ISO numeric id, ISO-3 for covered
 *                               countries, label anchor, dot count
 *   public/globe/borders.bin    country borders (1:110m) as Float32 [lat1, lon1, lat2, lon2]…
 *
 * points.bin layout (little-endian):
 *   Uint32 count | Int16 lat×100 [count] | Int16 lon×100 [count] | Uint16 country [count] | Uint8 kind [count]
 *   country = index into countries.json, 65535 = ocean. kind: 0 land grid, 1 small-country cluster, 2 ocean.
 *
 * Only needed again if the grid spacing or the shapes change. Outputs are committed.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { geoArea, geoBounds, geoCentroid, geoContains } from "d3-geo";
import type { Feature, FeatureCollection, MultiLineString, MultiPolygon, Polygon } from "geojson";
import { feature, mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";

const ROOT = process.cwd();
const OUT = join(ROOT, "public", "globe");
const LAND_STEP = 0.5; // degrees between dots (≈55 km at the equator)
const OCEAN_STEP = 2.5;
const MIN_DOTS = 14; // small covered countries get at least this many dots
const OCEAN = 65535;

/** ISO 3166 numeric → alpha-3 for every covered country (data/static/currencies.json). */
const COVERED: Record<string, string> = {
  "840": "USA", "040": "AUT", "056": "BEL", "100": "BGR", "191": "HRV", "196": "CYP", "233": "EST", "246": "FIN",
  "250": "FRA", "276": "DEU", "300": "GRC", "372": "IRL", "380": "ITA", "428": "LVA", "440": "LTU", "442": "LUX",
  "470": "MLT", "528": "NLD", "620": "PRT", "703": "SVK", "705": "SVN", "724": "ESP", "392": "JPN", "826": "GBR",
  "756": "CHE", "124": "CAN", "036": "AUS", "554": "NZL", "752": "SWE", "578": "NOR", "076": "BRA", "484": "MEX",
  "152": "CHL", "170": "COL", "604": "PER", "710": "ZAF", "792": "TUR", "616": "POL", "348": "HUN", "203": "CZE",
  "376": "ISR", "156": "CHN", "356": "IND", "360": "IDN", "410": "KOR", "158": "TWN", "608": "PHL", "764": "THA",
  "458": "MYS", "702": "SGP",
};

type Shape = Feature<Polygon | MultiPolygon, { name: string }>;
const topo50 = JSON.parse(readFileSync(join(ROOT, "node_modules/world-atlas/countries-50m.json"), "utf8")) as Topology;
const topo110 = JSON.parse(readFileSync(join(ROOT, "node_modules/world-atlas/countries-110m.json"), "utf8")) as Topology;
const shapes = (feature(topo50, topo50.objects.countries as GeometryCollection) as unknown as FeatureCollection<Polygon | MultiPolygon, { name: string }>).features as Shape[];

// Bounding boxes for a fast pre-filter (handles shapes that cross the antimeridian).
const boxes = shapes.map((f) => {
  const [[w, s], [e, n]] = geoBounds(f);
  return { w, s, e, n, wraps: w > e };
});
const inBox = (i: number, lon: number, lat: number) => {
  const b = boxes[i];
  if (lat < b.s || lat > b.n) return false;
  return b.wraps ? lon >= b.w || lon <= b.e : lon >= b.w && lon <= b.e;
};
function countryAt(lon: number, lat: number): number {
  for (let i = 0; i < shapes.length; i++) if (inBox(i, lon, lat) && geoContains(shapes[i], [lon, lat])) return i;
  return OCEAN;
}

/** Rows of dots, spaced so every row has the same ground spacing (a tidy "dot grid" look). */
function* grid(step: number): Generator<[number, number]> {
  for (let lat = -90 + step / 2; lat < 90; lat += step) {
    const n = Math.max(1, Math.round((360 * Math.cos((lat * Math.PI) / 180)) / step));
    for (let j = 0; j < n; j++) yield [lat, -180 + ((j + 0.5) * 360) / n];
  }
}

const lat: number[] = [];
const lon: number[] = [];
const ctry: number[] = [];
const kind: number[] = [];
const counts = new Array(shapes.length).fill(0);
const push = (la: number, lo: number, c: number, k: number) => {
  lat.push(la);
  lon.push(lo);
  ctry.push(c);
  kind.push(k);
};

const t0 = Date.now();
for (const [la, lo] of grid(LAND_STEP)) {
  const c = countryAt(lo, la);
  if (c !== OCEAN) {
    push(la, lo, c, 0);
    counts[c]++;
  }
}
console.log(`land dots: ${lat.length} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);

// Label anchor = centroid of the largest polygon (so the USA's isn't pulled toward Alaska/Hawaii).
function anchor(f: Shape): [number, number] {
  const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  let best = polys[0];
  let bestArea = -1;
  for (const p of polys) {
    const a = geoArea({ type: "Polygon", coordinates: p });
    if (a > bestArea) [best, bestArea] = [p, a];
  }
  const [lo, la] = geoCentroid({ type: "Polygon", coordinates: best });
  return [Number(la.toFixed(2)), Number(lo.toFixed(2))];
}

// Minimum dot cluster for small covered countries (Singapore, Malta, Luxembourg, …). Only the
// country's main shape gets one: some ISO codes also cover dependencies (036 = Australia AND the
// Ashmore and Cartier Islands), which must not sprout a fake cluster.
const primary = new Map<string, number>();
shapes.forEach((f, i) => {
  const iso3 = COVERED[String(f.id)];
  if (!iso3) return;
  const cur = primary.get(iso3);
  if (cur === undefined || geoArea(f) > geoArea(shapes[cur])) primary.set(iso3, i);
});
const clustered: string[] = [];
shapes.forEach((f, i) => {
  const iso3 = COVERED[String(f.id)];
  if (!iso3 || primary.get(iso3) !== i || counts[i] >= MIN_DOTS) return;
  const [la, lo] = anchor(f);
  const need = MIN_DOTS - counts[i];
  const pts: [number, number][] = [[la, lo]];
  for (let ring = 1; pts.length < need + 1; ring++) {
    const n = 6 * ring;
    for (let k = 0; k < n && pts.length < need + 1; k++) {
      const a = (2 * Math.PI * k) / n;
      const r = 0.16 * ring;
      pts.push([la + r * Math.sin(a), lo + (r * Math.cos(a)) / Math.cos((la * Math.PI) / 180)]);
    }
  }
  for (const [pla, plo] of pts.slice(0, need)) push(pla, plo, i, 1);
  counts[i] += need;
  clustered.push(`${f.properties.name} (+${need})`);
});
console.log(`small-country clusters: ${clustered.join(", ") || "none"}`);

let ocean = 0;
for (const [la, lo] of grid(OCEAN_STEP)) {
  if (countryAt(lo, la) === OCEAN) {
    push(la, lo, OCEAN, 2);
    ocean++;
  }
}
console.log(`ocean dots: ${ocean}`);

// ---- write points.bin ----
const n = lat.length;
const buf = new ArrayBuffer(4 + n * 2 * 3 + n);
const view = new DataView(buf);
view.setUint32(0, n, true);
let off = 4;
for (const v of lat) {
  view.setInt16(off, Math.round(v * 100), true);
  off += 2;
}
for (const v of lon) {
  view.setInt16(off, Math.round(v * 100), true);
  off += 2;
}
for (const v of ctry) {
  view.setUint16(off, v, true);
  off += 2;
}
for (const v of kind) {
  view.setUint8(off, v);
  off += 1;
}
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "points.bin"), Buffer.from(buf));

// ---- countries.json ----
const countries = shapes.map((f, i) => ({
  name: f.properties.name,
  id: f.id === undefined ? null : String(f.id),
  iso3: COVERED[String(f.id)] ?? null,
  anchor: anchor(f),
  dots: counts[i],
}));
writeFileSync(join(OUT, "countries.json"), JSON.stringify({ source: "Natural Earth 1:50m via world-atlas (public domain)", countries }) + "\n");

// ---- borders.bin (1:110m, shared borders only) ----
const borders = mesh(topo110, topo110.objects.countries as GeometryCollection, (a, b) => a !== b) as MultiLineString;
const seg: number[] = [];
for (const line of borders.coordinates)
  for (let k = 1; k < line.length; k++) seg.push(line[k - 1][1], line[k - 1][0], line[k][1], line[k][0]);
writeFileSync(join(OUT, "borders.bin"), Buffer.from(new Float32Array(seg).buffer));

const missing = Object.values(COVERED).filter((iso) => !countries.some((c) => c.iso3 === iso && c.dots > 0));
console.log(`wrote public/globe: ${n} dots (${(buf.byteLength / 1024).toFixed(0)} KB), ${countries.length} shapes, ${seg.length / 4} border segments`);
if (missing.length) {
  console.error(`covered countries without dots: ${missing.join(", ")}`);
  process.exit(1);
}
