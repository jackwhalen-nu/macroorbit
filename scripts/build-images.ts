/**
 * npm run build-images
 *
 * Draws the browser tab icon and the link preview image:
 *   app/icon.svg, app/favicon.ico   browser tab
 *   app/apple-icon.png              iPhone and iPad home screen
 *   public/link-preview.jpg         the picture shown when the link is shared (LinkedIn, iMessage, …)
 *
 * The preview is drawn from the site's own dots (public/globe), color scale and policy rates. It
 * shows no numbers, so it doesn't go out of date. Only re-run it to change how it looks. Made for a
 * Mac; a "Fontconfig" warning is harmless.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { toGlobeData } from "../lib/globe-data";
import { overlayDef, overlayValue } from "../lib/overlays";
import { buildScale, hexToRgb01 } from "../lib/scales";
import { Snapshot } from "../lib/schema";
import { NEUTRAL, THEMES } from "../lib/themes";

const ROOT = join(import.meta.dirname, "..");
const APP = join(ROOT, "app");
const DEG = Math.PI / 180;

// ---------------- Icons: the sidebar logo, bolder so it still reads at 16 px ----------------

const mark = (radius: number, scale = 1) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect width="32" height="32" rx="${radius}" fill="${NEUTRAL.canvas}"/>
  <g transform="translate(16 16) scale(${scale})">
    <ellipse rx="13.2" ry="3.7" transform="rotate(-24)" fill="none" stroke="#54a0fe" stroke-width="2.1"/>
    <circle r="8.2" fill="#e6e9ee"/>
    <path d="M-13.2 0A13.2 3.7 0 0 0 13.2 0" transform="rotate(-24)" fill="none" stroke="${NEUTRAL.canvas}" stroke-width="4.4"/>
    <path d="M-13.2 0A13.2 3.7 0 0 0 13.2 0" transform="rotate(-24)" fill="none" stroke="#54a0fe" stroke-width="2.1" stroke-linecap="round"/>
  </g>
</svg>
`;

const png = (svg: string, size: number) => sharp(Buffer.from(svg), { density: (72 * size) / 32 }).resize(size, size).png().toBuffer();

/** An .ico file holding PNG images (every current browser reads these). */
function ico(images: { size: number; data: Buffer }[]): Buffer {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size, at);
    head.writeUInt8(size, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((x) => x.data)]);
}

// ---------------- Link preview: 1200 × 630, drawn at twice the size and scaled down ----------------

const W = 1200;
const H = 630;
const SS = 2;
/** The globe on the page: centre and radius in final pixels, and the point facing the viewer. */
const GLOBE = { x: 850, y: 322, r: 282, lat: 14, lon: -38 };

type Rgb = [number, number, number];

function drawGlobe(): Float32Array {
  const w = W * SS;
  const h = H * SS;
  const px = new Float32Array(w * h * 3);
  const [bg, halo] = [hexToRgb01(NEUTRAL.canvas), hexToRgb01(THEMES.default.seq[3])];
  const cx = GLOBE.x * SS;
  const cy = GLOBE.y * SS;
  const R = GLOBE.r * SS;

  // Canvas color plus the atmosphere: brightest at the rim, fading outward and slightly inward.
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - cx, y - cy) / R - 1;
      const a = d >= 0 ? 0.72 * Math.exp(-d * 26) + 0.12 * Math.exp(-d * 6) : 0.72 * Math.exp(d * 34);
      for (let k = 0; k < 3; k++) px[(y * w + x) * 3 + k] = bg[k] + halo[k] * a;
    }

  const place = (lat: number, lon: number, lift = 0) => {
    const [la, lo, la0] = [lat * DEG, (lon - GLOBE.lon) * DEG, GLOBE.lat * DEG];
    const X = Math.cos(la) * Math.sin(lo);
    const Y = Math.sin(la);
    const Z = Math.cos(la) * Math.cos(lo);
    const k = 1 + lift;
    return { x: cx + R * k * X, y: cy - R * k * (Y * Math.cos(la0) - Z * Math.sin(la0)), z: Y * Math.sin(la0) + Z * Math.cos(la0) };
  };
  // Same soft dot as the live globe's shader, added to what is already there.
  const dot = (x: number, y: number, size: number, c: Rgb, alpha: number) => {
    const s = size * SS;
    for (let j = Math.floor(y - s / 2); j <= y + s / 2; j++)
      for (let i = Math.floor(x - s / 2); i <= x + s / 2; i++) {
        if (i < 0 || j < 0 || i >= w || j >= h) continue;
        const d = Math.hypot(i + 0.5 - x, j + 0.5 - y) / s;
        if (d > 0.5) continue;
        const t = Math.min(1, Math.max(0, (0.5 - d) / 0.38));
        const shape = (t * t * (3 - 2 * t) * 0.75 + Math.exp(-d * d * 18) * 0.55) * alpha;
        for (let k = 0; k < 3; k++) px[(j * w + i) * 3 + k] += c[k] * shape;
      }
  };

  // Countries colored by policy rate, exactly as the site first opens.
  const { currencies } = toGlobeData(Snapshot.parse(JSON.parse(readFileSync(join(ROOT, "data/snapshot.json"), "utf8"))));
  const def = overlayDef("policy_rate");
  const values = currencies.map((c) => ({ code: c.code, v: overlayValue(c, "policy_rate", "1d").v }));
  const scale = buildScale(def, values.filter((x): x is { code: string; v: number } => x.v !== null), "default");
  const meta = (JSON.parse(readFileSync(join(ROOT, "public/globe/countries.json"), "utf8")) as { countries: { iso3: string | null; anchor: [number, number]; dots: number }[] }).countries;
  const colorOf = meta.map((m): Rgb | null => {
    const i = m.iso3 ? currencies.findIndex((c) => c.countries.includes(m.iso3!)) : -1;
    if (i < 0) return null;
    const v = values[i].v;
    return hexToRgb01(v === null ? NEUTRAL.noData : scale.color(v));
  });

  const bin = readFileSync(join(ROOT, "public/globe/points.bin"));
  const n = bin.readUInt32LE(0);
  const [uncovered, ocean] = [hexToRgb01(NEUTRAL.uncovered), hexToRgb01(NEUTRAL.ocean)];
  for (let i = 0; i < n; i++) {
    const lat = bin.readInt16LE(4 + i * 2) / 100;
    const lon = bin.readInt16LE(4 + n * 2 + i * 2) / 100;
    const country = bin.readUInt16LE(4 + n * 4 + i * 2);
    const cluster = bin.readUInt8(4 + n * 6 + i) === 1;
    // Every other row and column, with bigger dots: at this size the full grid would blur together.
    if (!cluster && country !== 65535 && (Math.round((lat + 90) * 2 - 0.5) % 2 || Math.floor(((lon + 180) * Math.cos(lat * DEG)) / 0.5 + 0.001) % 2)) continue;
    const p = place(lat, lon);
    const front = Math.min(1, Math.max(0, (p.z + 0.02) / 0.3));
    if (front <= 0) continue;
    const c = country === 65535 ? ocean : colorOf[country];
    if (country === 65535) dot(p.x, p.y, 2.6, ocean, 0.5 * front);
    else if (c) dot(p.x, p.y, 5, c, front);
    else dot(p.x, p.y, 4, uncovered, 0.75 * front);
  }

  // Carry arcs: from the US to the five highest-carry currencies, as on the site.
  const anchor = (code: string) => {
    const iso = currencies.find((c) => c.code === code)!.countries[0];
    return meta.filter((m) => m.iso3 === iso).sort((a, b) => b.dots - a.dots)[0].anchor;
  };
  const vec = ([la, lo]: [number, number]) => [Math.cos(la * DEG) * Math.cos(lo * DEG), Math.cos(la * DEG) * Math.sin(lo * DEG), Math.sin(la * DEG)];
  const top = currencies.filter((c) => c.code !== "USD" && (c.carry.v ?? 0) > 0).sort((a, b) => b.carry.v! - a.carry.v!).slice(0, 5);
  const from = vec(anchor("USD"));
  for (const c of top) {
    const to = vec(anchor(c.code));
    const angle = Math.acos(Math.min(1, from.reduce((s, v, k) => s + v * to[k], 0)));
    const steps = Math.ceil(angle * R);
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const v = from.map((a, k) => (a * Math.sin((1 - t) * angle) + to[k] * Math.sin(t * angle)) / Math.sin(angle));
      const lift = Math.sin(Math.PI * t) * 0.32 * Math.min(1, angle / 1.6);
      const p = place(Math.asin(v[2]) / DEG, Math.atan2(v[1], v[0]) / DEG, lift);
      const seen = Math.min(1, Math.max(0, (p.z + lift * 1.5 + 0.05) / 0.25));
      if (seen > 0) dot(p.x, p.y, 2, halo, 0.16 * seen * Math.min(1, Math.min(t, 1 - t) * 8));
    }
  }
  return px;
}

/** Text as an image, in the Mac's own Helvetica Neue (the site's Inter is only on disk as .woff2, which sharp can't read). */
async function text(value: string, size: number, color: string, spacing = 0) {
  const { data, info } = await sharp({ text: { text: `<span foreground="${color}" letter_spacing="${Math.round(spacing * 1024)}">${value}</span>`, font: `Helvetica Neue, Arial ${size}`, rgba: true, dpi: 72 } }).png().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

async function preview(): Promise<Buffer> {
  const px = drawGlobe();
  const raw = Buffer.alloc(px.length);
  for (let i = 0; i < px.length; i++) raw[i] = Math.max(0, Math.min(255, Math.round(px[i] * 255)));
  const [name, tag1, tag2, sub] = await Promise.all([text("macroorbit", 40, "#e6e9ee", 0.4), text("FX × rates,", 84, "#ffffff", -1.5), text("mapped", 84, "#ffffff", -1.5), text("G10 and 20 emerging markets", 30, "#aab0b9")]);
  const logo = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="52" height="52" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="6.2" stroke="#e6e9ee" stroke-width="1.5"/><ellipse cx="12" cy="12" rx="10.6" ry="4.2" transform="rotate(-24 12 12)" stroke="#8A9099" stroke-width="1.2"/><circle cx="21" cy="8" r="1.5" fill="#e6e9ee"/></svg>`)).png().toBuffer();
  const X = 72;
  return sharp(await sharp(raw, { raw: { width: W * SS, height: H * SS, channels: 3 } }).resize(W, H).png().toBuffer())
    .composite([
      { input: logo, left: X - 4, top: 70 },
      { input: name.data, left: X + 62, top: 79 },
      { input: tag1.data, left: X, top: 250 },
      { input: tag2.data, left: X, top: 346 },
      { input: sub.data, left: X, top: 500 },
    ])
    .jpeg({ quality: 90, chromaSubsampling: "4:4:4", mozjpeg: true })
    .toBuffer();
}

const icon = mark(7);
writeFileSync(join(APP, "icon.svg"), icon);
writeFileSync(join(APP, "favicon.ico"), ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await png(icon, size) })))));
writeFileSync(join(APP, "apple-icon.png"), await png(mark(0, 0.88), 180)); // iOS rounds the corners itself
const og = await preview();
writeFileSync(join(ROOT, "public/link-preview.jpg"), og);
console.log(`wrote app/icon.svg, app/favicon.ico, app/apple-icon.png and public/link-preview.jpg (${Math.round(og.length / 1024)} KB)`);
