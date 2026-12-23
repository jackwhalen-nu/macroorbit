/**
 * Small, dependency-free date helpers. All dates are ISO strings in UTC ("YYYY-MM-DD").
 * Business days = Monday–Friday (public holidays are not modelled).
 */

const DAY_MS = 86_400_000;

export const parseIso = (s: string): Date => new Date(`${s.slice(0, 10)}T00:00:00Z`);
export const toIso = (d: Date): string => d.toISOString().slice(0, 10);
export const todayUtc = (): string => toIso(new Date());

export function addDays(s: string, n: number): string {
  return toIso(new Date(parseIso(s).getTime() + n * DAY_MS));
}

/** Calendar months, clamped to the end of the target month (Jan 31 + 1M = Feb 28/29). */
export function addMonths(s: string, n: number): string {
  const d = parseIso(s);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + n;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return toIso(new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), lastDay))));
}

/** Whole calendar days from a to b (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((parseIso(b).getTime() - parseIso(a).getTime()) / DAY_MS);
}

export const isWeekend = (s: string): boolean => {
  const wd = parseIso(s).getUTCDay();
  return wd === 0 || wd === 6;
};

/** Weekdays strictly after a, up to and including b. Negative if b < a. */
export function businessDaysBetween(a: string, b: string): number {
  if (b < a) return -businessDaysBetween(b, a);
  let n = 0;
  for (let d = addDays(a, 1); d <= b; d = addDays(d, 1)) if (!isWeekend(d)) n++;
  return n;
}

/** Add n weekdays to s. */
export function addBusinessDays(s: string, n: number): string {
  let d = s;
  let left = n;
  while (left > 0) {
    d = addDays(d, 1);
    if (!isWeekend(d)) left--;
  }
  return d;
}

/** "2026-10" → 2026*12 + 9 (a month counter for comparing monthly periods). */
export const monthIndex = (s: string): number => Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7)) - 1;
