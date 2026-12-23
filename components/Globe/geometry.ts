/**
 * Loads the prebuilt globe geometry (scripts/build-globe.ts → public/globe/) and provides a fast
 * nearest-dot lookup for hover.
 */
export interface CountryMeta {
  name: string;
  id: string | null;
  iso3: string | null;
  anchor: [lat: number, lon: number];
  dots: number;
}

export interface GlobeGeometry {
  count: number;
  latDeg: Float32Array;
  lonDeg: Float32Array;
  country: Uint16Array;
  kind: Uint8Array;
  countries: CountryMeta[];
  /** [lat1, lon1, lat2, lon2, …] in degrees. */
  borders: Float32Array;
  buckets: Map<number, number[]>;
}

export const OCEAN = 65535;
const CELL = 2; // degrees per lookup cell
const cellKey = (lat: number, lon: number) => Math.floor((lat + 90) / CELL) * 1000 + Math.floor((((lon + 180) % 360) + 360) % 360 / CELL);

export async function loadGlobeGeometry(base = ""): Promise<GlobeGeometry> {
  const [pts, meta, borders] = await Promise.all([
    fetch(`${base}/globe/points.bin`).then((r) => {
      if (!r.ok) throw new Error(`points.bin: HTTP ${r.status}`);
      return r.arrayBuffer();
    }),
    fetch(`${base}/globe/countries.json`).then((r) => r.json() as Promise<{ countries: CountryMeta[] }>),
    fetch(`${base}/globe/borders.bin`).then((r) => r.arrayBuffer()),
  ]);
  const view = new DataView(pts);
  const count = view.getUint32(0, true);
  const latDeg = new Float32Array(count);
  const lonDeg = new Float32Array(count);
  const country = new Uint16Array(count);
  const kind = new Uint8Array(count);
  let off = 4;
  for (let i = 0; i < count; i++, off += 2) latDeg[i] = view.getInt16(off, true) / 100;
  for (let i = 0; i < count; i++, off += 2) lonDeg[i] = view.getInt16(off, true) / 100;
  for (let i = 0; i < count; i++, off += 2) country[i] = view.getUint16(off, true);
  for (let i = 0; i < count; i++, off += 1) kind[i] = view.getUint8(off);

  const buckets = new Map<number, number[]>();
  for (let i = 0; i < count; i++) {
    if (country[i] === OCEAN) continue;
    const k = cellKey(latDeg[i], lonDeg[i]);
    const b = buckets.get(k);
    if (b) b.push(i);
    else buckets.set(k, [i]);
  }
  return { count, latDeg, lonDeg, country, kind, countries: meta.countries, borders: new Float32Array(borders), buckets };
}

/** Index of the nearest land dot within `maxDeg` (great-circle-ish), or -1. */
export function nearestDot(g: GlobeGeometry, lat: number, lon: number, maxDeg = 1.2): number {
  let best = -1;
  let bestD = maxDeg * maxDeg;
  const cosLat = Math.cos((lat * Math.PI) / 180);
  for (let dLat = -CELL; dLat <= CELL; dLat += CELL)
    for (let dLon = -CELL; dLon <= CELL; dLon += CELL) {
      const b = g.buckets.get(cellKey(lat + dLat, lon + dLon));
      if (!b) continue;
      for (const i of b) {
        let dl = Math.abs(g.lonDeg[i] - lon);
        if (dl > 180) dl = 360 - dl;
        const d = (g.latDeg[i] - lat) ** 2 + (dl * cosLat) ** 2;
        if (d < bestD) [best, bestD] = [i, d];
      }
    }
  return best;
}
