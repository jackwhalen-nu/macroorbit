/**
 * Freshness rules (SPEC.md §6, with the Step 4 pick that limits count from each source's
 * NORMAL publication lag):
 *
 *   daily data (FX, daily yields)  OK until  as_of + normal lag + 5 business days
 *   monthly data (CPI, monthly yields) OK until the end of month  as_of + normal lag + 2 months
 *   annual data (GDP, current account) OK until one release is missed (year + 2, end of June)
 *   policy rates  valid until the next scheduled decision:
 *       0 scheduled decisions since as_of → OK
 *       1 decision since as_of            → STALE (shown, labelled "stale")
 *       2+ decisions since as_of          → MISSING
 *     (no published schedule → the daily rule, using the source's lag)
 *
 * A value that is past its limit is dropped (null with a reason). A value carried over from the
 * last good snapshot because a fetch failed is always at least STALE.
 */
import { addBusinessDays, monthIndex } from "./dates";

export type Lag =
  | { kind: "daily"; businessDays: number }
  | { kind: "monthly"; months: number }
  | { kind: "annual" };

/**
 * The normal delay behind an exchange rate kept from an earlier run, from the source saved with it.
 * The BIS and the Fed's weekly H.10 run about a week behind, so their last values stay valid longer.
 */
export function keptSpotLag(source: string): Lag {
  return { kind: "daily", businessDays: source.startsWith("BIS ") ? 7 : source.startsWith("Federal Reserve H.10") ? 6 : 2 };
}

export const LIMITS = { dailyBusinessDays: 5, monthlyMonths: 2 } as const;

export type Status = "ok" | "stale" | "missing";
export interface Freshness {
  status: Status;
  reason?: string;
}

/** Is a value with this as_of still inside its limit today? */
export function withinLimit(asOf: string, lag: Lag, today: string): { ok: boolean; deadline: string } {
  if (lag.kind === "daily") {
    const deadline = addBusinessDays(asOf.slice(0, 10), lag.businessDays + LIMITS.dailyBusinessDays);
    return { ok: today <= deadline, deadline };
  }
  if (lag.kind === "monthly") {
    const last = monthIndex(asOf) + lag.months + LIMITS.monthlyMonths;
    const deadline = `${Math.floor(last / 12)}-${String((last % 12) + 1).padStart(2, "0")}`;
    return { ok: monthIndex(today) <= last, deadline };
  }
  const deadline = `${Number(asOf.slice(0, 4)) + 2}-06-30`;
  return { ok: today <= deadline, deadline };
}

/** Scheduled decisions on or after as_of and on or before today (i.e. possibly not reflected). */
export function decisionsSince(asOf: string, decisions: string[], today: string): string[] {
  return decisions.filter((d) => d >= asOf.slice(0, 10) && d <= today);
}

export interface FreshnessInput {
  asOf: string;
  lag: Lag;
  today: string;
  /** Value came from the previous snapshot because today's fetch failed. */
  carriedOver?: boolean;
  carriedReason?: string;
  /** Policy rates only: scheduled decision dates and how far the published calendar runs. */
  policy?: { decisions: string[]; calendarThrough: string | null; source: string };
}

export function assessFreshness(x: FreshnessInput): Freshness {
  const carry = x.carriedOver ? `today's fetch failed (${x.carriedReason ?? "error"}); showing last good value` : null;

  if (x.policy && x.policy.calendarThrough && x.today <= x.policy.calendarThrough) {
    const missed = decisionsSince(x.asOf, x.policy.decisions, x.today);
    if (missed.length >= 2)
      return { status: "missing", reason: `${missed.length} scheduled decisions (${missed.join(", ")}) since this value (${x.asOf})` };
    if (missed.length === 1) {
      const why = `decision on ${missed[0]} may not be reflected yet in ${x.policy.source} (data as of ${x.asOf})`;
      return { status: "stale", reason: carry ? `${carry}; ${why}` : why };
    }
    return carry ? { status: "stale", reason: carry } : { status: "ok" };
  }

  const lim = withinLimit(x.asOf, x.lag, x.today);
  if (!lim.ok) return { status: "missing", reason: `past staleness limit (data as of ${x.asOf}, limit ${lim.deadline})` };
  return carry ? { status: "stale", reason: carry } : { status: "ok" };
}
