/** Shared rules for the AI summaries (SPEC.md §7). */

/** After this many days the panel adds an amber "May be out of date" label. */
export const SUMMARY_MAX_AGE_DAYS = 7;

/** One-line "how a desk would think about it" (SPEC.md §11): on in the public build. */
export const DESK_VIEW = process.env.NEXT_PUBLIC_DESK_VIEW !== "0";

export const summaryAgeDays = (asOf: string, nowMs: number): number => Math.floor((nowMs - Date.parse(`${asOf}T00:00:00Z`)) / 86_400_000);

export const isSummaryOutdated = (asOf: string, nowMs: number): boolean => summaryAgeDays(asOf, nowMs) > SUMMARY_MAX_AGE_DAYS;
