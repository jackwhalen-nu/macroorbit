/**
 * The eight globe overlays (SPEC.md §4): what each one shows, where its number comes from in the
 * snapshot, and how it is colored.
 *
 * Color meaning is the same everywhere: the theme's positive pole = good for the currency
 * (stronger, more carry, higher real rate, surplus, a hike); the negative pole = bad for it
 * (weaker, inflation above target, a cut); neutral gray = around zero / a hold.
 */
import type { GCurrency, GField } from "./globe-data";

export type OverlayId =
  | "policy_rate"
  | "real_rate"
  | "carry_vs_usd"
  | "currency_move"
  | "inflation_vs_target"
  | "policy_direction"
  | "yield_10y"
  | "current_account";

export type MoveWindow = "1d" | "1m" | "ytd";
export type Direction = "hike" | "hold" | "cut";

export interface OverlayDef {
  id: OverlayId;
  label: string;
  unit: "%" | "pp" | "% of GDP" | "";
  kind: "sequential" | "diverging" | "categorical";
  /** Diverging only: +1 = positive values take the positive pole; −1 = reversed (inflation above target is bad). */
  polarity?: 1 | -1;
  /** Show + / − signs on values. */
  signed: boolean;
  /** Diverging only: words for the low and high ends of the legend. */
  ends?: [string, string];
  definition: string;
  updates: string;
}

export const OVERLAYS: OverlayDef[] = [
  { id: "policy_rate", label: "Policy rate", unit: "%", kind: "sequential", signed: false, definition: "Central bank headline rate. ECB = deposit facility rate; Fed = target range midpoint.", updates: "At each decision" },
  { id: "real_rate", label: "Real policy rate", unit: "%", kind: "diverging", polarity: 1, signed: true, ends: ["negative", "positive"], definition: "Policy rate minus latest CPI year-over-year (ex-post real rate).", updates: "Monthly (CPI)" },
  { id: "carry_vs_usd", label: "Carry vs USD", unit: "pp", kind: "diverging", polarity: 1, signed: true, ends: ["below US rate", "above US rate"], definition: "Policy rate minus the US policy rate: a proxy for the annual carry of holding the currency against USD.", updates: "Daily" },
  { id: "currency_move", label: "Currency move vs USD", unit: "%", kind: "diverging", polarity: 1, signed: true, ends: ["weaker", "stronger"], definition: "% change vs USD. Positive = the currency strengthened.", updates: "Daily" },
  { id: "inflation_vs_target", label: "Inflation vs target", unit: "pp", kind: "diverging", polarity: -1, signed: true, ends: ["below target", "above target"], definition: "Latest CPI year-over-year minus the central bank's target midpoint.", updates: "Monthly" },
  { id: "policy_direction", label: "Policy direction", unit: "", kind: "categorical", signed: false, definition: "Last move: hike, hold or cut.", updates: "At each decision" },
  { id: "yield_10y", label: "10-year yield", unit: "%", kind: "sequential", signed: false, definition: "Local-currency government 10Y yield. Countries without free data show “No data.”", updates: "Daily or monthly, per source" },
  { id: "current_account", label: "Current account", unit: "% of GDP", kind: "diverging", polarity: 1, signed: true, ends: ["deficit", "surplus"], definition: "Latest current account balance as % of GDP.", updates: "Quarterly or annual" },
];

export const overlayDef = (id: OverlayId): OverlayDef => OVERLAYS.find((o) => o.id === id)!;

export const MOVE_WINDOWS: { id: MoveWindow; label: string }[] = [
  { id: "1d", label: "1D" },
  { id: "1m", label: "1M" },
  { id: "ytd", label: "YTD" },
];

/** A numeric overlay value with its provenance, as shown in the tooltip. */
export interface OverlayValue extends GField {
  /** Policy direction only. */
  direction?: Direction;
  monthsSinceChange?: number | null;
}

export function monthsBetween(a: string, b: string): number {
  const [ya, ma] = [Number(a.slice(0, 4)), Number(a.slice(5, 7))];
  const [yb, mb] = [Number(b.slice(0, 4)), Number(b.slice(5, 7))];
  return (yb - ya) * 12 + (mb - ma);
}

/** Read one currency's value for an overlay straight from the snapshot fields. */
export function overlayValue(c: GCurrency, id: OverlayId, window: MoveWindow = "1d"): OverlayValue {
  switch (id) {
    case "policy_rate":
      return c.policy;
    case "real_rate":
      return c.realRate;
    case "carry_vs_usd":
      return c.carry;
    case "inflation_vs_target":
      return c.inflationGap;
    case "yield_10y":
      return c.yield10y;
    case "current_account":
      return c.currentAccount;
    case "currency_move": {
      if (c.spot.na) return { v: null, asOf: null, na: true, missing: c.spot.missing ?? "USD is the base currency" };
      const v = c.moves[window];
      return {
        v,
        asOf: c.spot.asOf,
        source: c.spot.source,
        ...(c.spot.stale ? { stale: c.spot.stale } : {}),
        ...(v === null ? { missing: c.moves.missing ?? `no ${window.toUpperCase()} comparison available` } : {}),
      };
    }
    case "policy_direction": {
      const p = c.policy;
      if (p.na) return { v: null, asOf: null, na: true, missing: p.missing };
      const direction: Direction | undefined = p.lastDecision?.direction ?? p.lastChange?.direction ?? (p.noChangeSince ? "hold" : undefined);
      if (!direction) return { v: null, asOf: p.asOf, missing: p.missing ?? "no decision history" };
      const since = p.lastChange?.date ?? null;
      return {
        v: null,
        asOf: p.lastDecision?.date ?? p.asOf,
        source: p.source,
        ...(p.stale ? { stale: p.stale } : {}),
        direction,
        monthsSinceChange: since && p.asOf ? monthsBetween(since, p.asOf) : null,
      };
    }
  }
}

/** Has a usable value (a number, or a direction for the categorical overlay). */
export const hasValue = (x: OverlayValue) => x.v !== null || x.direction !== undefined;

const MINUS = "\u2212";
export function formatValue(v: number, def: Pick<OverlayDef, "unit" | "signed">, digits = 2): string {
  const sign = def.signed ? (v > 0 ? "+" : v < 0 ? MINUS : "") : v < 0 ? MINUS : "";
  const unit = def.unit === "%" ? "%" : def.unit ? ` ${def.unit}` : "";
  return `${sign}${Math.abs(v).toFixed(digits)}${unit}`;
}

/** Up/down arrow for signed values (never color alone, SPEC.md §10). */
export const arrow = (v: number) => (v > 0 ? "▲" : v < 0 ? "▼" : "■");

export const DIRECTION_LABEL: Record<Direction, string> = { hike: "Hike", hold: "Hold", cut: "Cut" };
