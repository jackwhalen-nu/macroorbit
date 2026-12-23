/** Shared display formatting (dates, spot levels, signed numbers). */

const MINUS = "\u2212";

/** "2026-12-22" → "Dec 22, 2026"; "2026-10" → "Oct 2026"; "2025" → "2025". */
export function fmtDate(s: string | null | undefined): string {
  if (!s) return "—";
  if (/^\d{4}$/.test(s)) return s;
  const d = new Date(`${s.length === 7 ? `${s}-01` : s.slice(0, 10)}T00:00:00Z`);
  return s.length === 7
    ? d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })
    : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** Decimal places for a spot level, by magnitude (1.0690, 161.684, 18430.40). */
export const spotDigits = (v: number) => (v >= 1000 ? 2 : v >= 20 ? 3 : 4);

export const fmtSpot = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: spotDigits(v), maximumFractionDigits: spotDigits(v) });

/** Signed number with a real minus sign and thousands separators: +1,350.2 / −115.0 */
export function fmtSigned(v: number, digits = 2, unit = ""): string {
  const sign = v > 0 ? "+" : v < 0 ? MINUS : "";
  const body = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${sign}${body}${unit}`;
}

/** Whole days from a to b (ISO dates). */
export const daysUntil = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
