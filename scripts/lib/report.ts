/** Coverage report printed at the end of fetch-data: what's OK, stale, missing, and why. */
import type { Snapshot } from "../../lib/schema";

const FIELDS = [
  ["spot", "Spot"],
  ["policy_rate", "Policy rate"],
  ["cpi_yoy", "CPI YoY"],
  ["real_rate", "Real rate"],
  ["carry_vs_usd", "Carry vs USD"],
  ["forwards", "Forwards"],
  ["gdp_growth", "GDP growth"],
  ["current_account_pct_gdp", "Current account"],
  ["yield_10y", "10Y yield"],
] as const;

type Cell = { value?: number | null; stale: boolean; stale_reason?: string; missing_reason?: string; not_applicable?: boolean; "3m"?: unknown };

export function printCoverage(s: Snapshot, got?: Record<string, Map<string, { provider?: string; errors: string[] }>>) {
  console.log("\nCoverage report");
  console.log("  field              ok  stale  missing  n/a");
  const stale: string[] = [];
  const miss: string[] = [];
  for (const [key, label] of FIELDS) {
    let ok = 0, st = 0, mi = 0, na = 0;
    for (const c of s.currencies) {
      const cell = c[key] as unknown as Cell;
      const has = key === "forwards" ? cell["3m"] !== null : cell.value !== null;
      if (cell.not_applicable) na++;
      else if (!has) {
        mi++;
        miss.push(`${c.code} ${label}: ${cell.missing_reason}`);
      } else if (cell.stale) {
        st++;
        stale.push(`${c.code} ${label}: ${cell.stale_reason}`);
      } else ok++;
    }
    console.log(`  ${label.padEnd(17)} ${String(ok).padStart(3)}  ${String(st).padStart(5)}  ${String(mi).padStart(7)}  ${String(na).padStart(3)}`);
  }
  // Derived fields repeat their inputs' problems; list only the root causes.
  const root = (lines: string[]) => lines.filter((l) => !/(Real rate|Carry vs USD|Forwards): (input missing|uses a stale input)/.test(l));
  if (root(stale).length) {
    console.log("\nStale (shown with a 'stale' label):");
    for (const l of root(stale)) console.log(`  - ${l}`);
  }
  if (root(miss).length) {
    console.log("\nMissing (shown as n/a with the reason):");
    for (const l of root(miss)) console.log(`  - ${l}`);
  }
  if (got) {
    const fallbacks: string[] = [];
    for (const [field, m] of Object.entries(got))
      for (const [code, g] of m) if (g.provider && g.errors.length) fallbacks.push(`${code} ${field}: used ${g.provider} because ${g.errors.join("; ")}`);
    if (fallbacks.length) {
      console.log("\nFallbacks used:");
      for (const l of fallbacks) console.log(`  - ${l}`);
    }
  }
}
