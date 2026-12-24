/**
 * The time slider's past dates: rebuilds each currency as it stood on a trading day in the past year,
 * from the exchange-rate and policy-rate history in the snapshot. Only the overlays whose history is
 * on file move (PAST_OVERLAYS); nothing is estimated, so a gap shows as "No data" with the reason.
 *
 * The slider's last day is the live snapshot itself, so it always matches the rest of the site.
 */
import { addDays, addMonths } from "./dates";
import { type GCurrency, type GField, type GlobeData, expandCompact } from "./globe-data";
import { type History, computeMoves, currencyMovePct, lastOnOrBefore, type PairStyle } from "./moves";
import { type MoveWindow, type OverlayId, overlayValue } from "./overlays";

export const PAST_OVERLAYS: readonly OverlayId[] = ["policy_rate", "carry_vs_usd", "currency_move"];
export const hasPast = (id: OverlayId) => PAST_OVERLAYS.includes(id);

/** A quote older than this many days doesn't count as that day's rate (long weekends and holidays do). */
const MAX_GAP_DAYS = 10;
const r3 = (x: number) => Number(x.toFixed(3));

/** Trading days in the past year, oldest first: days when at least half of the currencies have a rate. */
export function pastDates(data: GlobeData): string[] {
  const from = addMonths(data.asOfDate, -12);
  const count = new Map<string, number>();
  const withHistory = data.currencies.filter((c) => c.history.start);
  for (const c of withHistory) for (const [d] of expandCompact(c.history)) if (d >= from) count.set(d, (count.get(d) ?? 0) + 1);
  return [...count].filter(([, n]) => n * 2 >= withHistory.length).map(([d]) => d).sort();
}

/** Where "play" goes next: the first trading day at least a week later, or the last day. */
export function weekLater(dates: string[], index: number): number {
  const next = addDays(dates[index], 7);
  const i = dates.findIndex((d) => d >= next);
  return i < 0 ? dates.length - 1 : i;
}

/** Quarter starts along the slider, leaving room for the labels at both ends. `at` runs from 0 to 1. */
export function yearTicks(dates: string[]): { date: string; label: string; at: number }[] {
  const names: Record<string, string> = { "01": "Jan", "04": "Apr", "07": "Jul", "10": "Oct" };
  return dates
    .map((date, i) => ({ date, label: names[date.slice(5, 7)], at: i / (dates.length - 1), first: i > 0 && dates[i - 1].slice(0, 7) !== date.slice(0, 7) }))
    .filter((t) => t.first && t.label && t.at > 0.25 && t.at < 0.86)
    .map(({ date, label, at }) => ({ date, label, at }));
}

const gap = (missing: string): GField => ({ v: null, asOf: null, missing });

function spotOn(c: GCurrency, history: History, date: string): Pick<GCurrency, "spot" | "moves"> {
  const none = (missing: string) => ({ spot: gap(missing), moves: { "1d": null, "1m": null, ytd: null, from: { "1d": null, "1m": null, ytd: null }, missing } });
  if (c.spot.na || !c.pair) return { spot: c.spot, moves: c.moves };
  const upTo = history.filter(([d]) => d <= date);
  const last = upTo.at(-1);
  if (!last) return none("No exchange rate on file for this date");
  const afterData = c.spot.asOf !== null && date > c.spot.asOf; // the source stopped: same rule as the live globe
  if (!afterData && last[0] < addDays(date, -MAX_GAP_DAYS)) return none("No exchange rate on file for this date");

  const style: PairStyle = c.pair.startsWith("USD/") ? "USD/XXX" : "XXX/USD";
  const m = computeMoves(upTo, style);
  // Year to date needs the last quote of the year before, which can be older than the saved history.
  const year = String(Number(last[0].slice(0, 4)) - 1);
  const anchor = c.past.yearEnds[year];
  const ytd = m.ytd ?? (anchor ? currencyMovePct(last[1], anchor, style) : null);
  const round = (x: number | null) => (x === null ? null : r3(x));
  return {
    spot: { v: last[1], asOf: last[0], ...(c.spot.source ? { source: c.spot.source } : {}), ...(c.spot.url ? { url: c.spot.url } : {}), ...(afterData && c.spot.stale ? { stale: c.spot.stale } : {}) },
    moves: {
      "1d": round(m["1d"]),
      "1m": round(m["1m"]),
      ytd: round(ytd),
      from: { ...m.from, ytd: m.from.ytd ?? (anchor ? `${year}-12-31` : null) },
      ...(m["1m"] === null || ytd === null ? { missing: "The starting rate for this move is older than the history on file" } : {}),
    },
  };
}

function policyOn(c: GCurrency, date: string): GCurrency["policy"] {
  const p = c.policy;
  if (p.na) return p;
  const rest = { ...p }; // without the parts that only describe today's rate
  delete rest.effectiveFrom;
  delete rest.noChangeSince;
  const now = lastOnOrBefore(c.past.rates, date);
  const base = { ...rest, lastChange: null, lastDecision: null, nextMeeting: null };
  if (!now) return { ...base, ...gap("No policy rate on file for this date"), stale: undefined };
  const afterData = p.asOf !== null && date > p.asOf;
  return { ...base, v: now[1], asOf: afterData ? p.asOf : date, missing: undefined, stale: afterData ? p.stale : undefined };
}

/** Every currency as it stood on `date`. Fields without a saved history keep their latest value. */
export function currenciesOn(data: GlobeData, date: string): GCurrency[] {
  const policies = data.currencies.map((c) => policyOn(c, date));
  const us = policies[data.currencies.findIndex((c) => c.code === "USD")];
  return data.currencies.map((c, i) => {
    const policy = policies[i];
    const carry: GField = c.carry.na
      ? c.carry
      : policy.v === null || us.v === null
        ? gap("No policy rate on file for this date")
        : {
            v: r3(policy.v - us.v),
            asOf: policy.asOf,
            ...(c.carry.source ? { source: c.carry.source } : {}),
            ...(policy.stale || us.stale ? { stale: policy.stale ?? us.stale } : {}),
          };
    return { ...c, ...spotOn(c, [...expandCompact(c.past.prior), ...expandCompact(c.history)], date), policy, carry };
  });
}

/**
 * An overlay's values across the whole year, sampled weekly, plus today's. The slider's color scale is
 * fitted to these, so a color means the same number on every date.
 */
export function yearOfValues(data: GlobeData, id: OverlayId, window: MoveWindow): number[] {
  const dates = pastDates(data);
  const out: number[] = [];
  const add = (cs: GCurrency[]) => {
    for (const c of cs) {
      const v = overlayValue(c, id, window).v;
      if (v !== null) out.push(v);
    }
  };
  for (let i = 0; i < dates.length - 1; i = weekLater(dates, i)) add(currenciesOn(data, dates[i]));
  add(data.currencies);
  return out;
}
