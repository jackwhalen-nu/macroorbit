/**
 * Overlay color scales (SPEC.md §4 scale rules):
 *  - color-blind-safe ramps (lib/themes.ts), diverging scales centred on 0;
 *  - scales capped at the 90th percentile so outliers (e.g. TRY rates) don't wash out every
 *    other country — values beyond the cap take the end color; the tooltip shows the raw value.
 */
import { interpolateLab, piecewise } from "d3-interpolate";
import { scaleDiverging, scaleSequential } from "d3-scale";
import { type Direction, type OverlayDef, formatValue } from "./overlays";
import { THEMES, type ThemeId } from "./themes";

export const CAP_QUANTILE = 0.9;

/** Linear-interpolated quantile of a numeric array (p in [0, 1]). */
export function quantile(values: number[], p: number): number {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}

/** Round up to a legend-friendly number (0.5 steps below 5, 1 below 20, 5 above). */
export function niceCeil(x: number): number {
  if (!(x > 0)) return 1;
  const step = x <= 5 ? 0.5 : x <= 20 ? 1 : 5;
  return Math.ceil(x / step - 1e-9) * step;
}

export interface OverlayScale {
  kind: OverlayDef["kind"];
  /** sequential: [lo, hi]; diverging: [−m, 0, m]; categorical: [] */
  domain: number[];
  color: (v: number) => string;
  categoryColor: (d: Direction) => string;
  /** Gradient stops for the legend (t in 0..1, left → right). */
  stops: { t: number; color: string }[];
  ticks: { t: number; label: string }[];
  /** Currencies whose raw value lies beyond the capped domain. */
  beyond: { code: string; v: number }[];
}

const toHex = (c: string): string => {
  if (c.startsWith("#")) return c;
  const m = c.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
  return m ? "#" + [m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, "0")).join("") : c;
};

/** `fitTo`: the numbers the scale's range is fitted to, when that isn't just the values shown (the time slider). */
export function buildScale(def: OverlayDef, values: { code: string; v: number }[], theme: ThemeId, fitTo?: number[]): OverlayScale {
  const t = THEMES[theme];
  const div = def.polarity === -1 ? [...t.div].reverse() : [...t.div];
  const categoryColor = (d: Direction) => (d === "hike" ? t.div[t.div.length - 1] : d === "cut" ? t.div[0] : t.div[3]);
  const nums = fitTo ?? values.map((x) => x.v);
  const N = 24;

  if (def.kind === "categorical") {
    return { kind: def.kind, domain: [], color: () => t.div[3], categoryColor, stops: [], ticks: [], beyond: [] };
  }

  if (def.kind === "sequential") {
    const lo = Math.min(0, ...(nums.length ? nums : [0]));
    const hi = Math.max(lo + 1, niceCeil(quantile(nums, CAP_QUANTILE)));
    const s = scaleSequential(piecewise(interpolateLab, [...t.seq])).domain([lo, hi]).clamp(true);
    const color = (v: number) => toHex(s(v));
    return {
      kind: def.kind,
      domain: [lo, hi],
      color,
      categoryColor,
      stops: Array.from({ length: N + 1 }, (_, i) => ({ t: i / N, color: color(lo + ((hi - lo) * i) / N) })),
      ticks: [
        { t: 0, label: formatValue(lo, def, lo % 1 ? 1 : 0) },
        { t: 0.5, label: formatValue((lo + hi) / 2, def, ((lo + hi) / 2) % 1 ? 1 : 0) },
        { t: 1, label: `${formatValue(hi, def, hi % 1 ? 1 : 0)}${values.some((x) => x.v > hi) ? "+" : ""}` },
      ],
      beyond: values.filter((x) => x.v > hi || x.v < lo),
    };
  }

  const m = niceCeil(quantile(nums.map(Math.abs), CAP_QUANTILE));
  const s = scaleDiverging(piecewise(interpolateLab, div)).domain([-m, 0, m]).clamp(true);
  const color = (v: number) => toHex(s(v));
  return {
    kind: def.kind,
    domain: [-m, 0, m],
    color,
    categoryColor,
    stops: Array.from({ length: N + 1 }, (_, i) => ({ t: i / N, color: color(-m + (2 * m * i) / N) })),
    ticks: [
      { t: 0, label: formatValue(-m, def, m % 1 ? 1 : 0) },
      { t: 0.5, label: "0" },
      { t: 1, label: formatValue(m, def, m % 1 ? 1 : 0) },
    ],
    beyond: values.filter((x) => Math.abs(x.v) > m),
  };
}

/** "#rrggbb" → [r, g, b] in 0..1 (for WebGL attributes). */
export function hexToRgb01(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
