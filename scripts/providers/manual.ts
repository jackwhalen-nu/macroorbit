/**
 * Hand-maintained policy rates (data/static/policy-rates-manual.json), for central banks with no
 * free machine-readable source (currently Taiwan's CBC). Every entry links to the official press
 * release. The value's as_of is the last time a human checked it ("checked"); the scheduled-decision
 * rule then flags it stale after the next meeting until someone updates the file.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ManualPolicyRatesFile } from "../../lib/schema";
import { emptyResult, failAll, type DataProvider, type Field, type ProviderResult } from "./types";

export const manualPolicy: DataProvider = {
  id: "manual",
  name: "Hand-maintained from official press releases",
  homepage: "data/static/policy-rates-manual.json",
  terms: "Each entry cites the central bank's own press release.",
  covers: { policy_rate: ["TWD"] },
  async fetch(_field: Field, currencies: string[]): Promise<ProviderResult> {
    try {
      const file = ManualPolicyRatesFile.parse(JSON.parse(readFileSync(join(process.cwd(), "data/static/policy-rates-manual.json"), "utf8")));
      const res = emptyResult();
      for (const c of currencies) {
        const e = file.rates.find((r) => r.currency === c);
        if (!e) {
          res.errors.set(c, "no hand-maintained entry");
          continue;
        }
        const hist = [...e.history].sort((a, b) => (a.effective < b.effective ? -1 : 1));
        const points: [string, number][] = [];
        for (const h of hist) {
          if (points.length === 0 && h.previous !== null) points.push([h.decision_date, h.previous]);
          points.push([h.effective, h.value]);
        }
        // Mark the value as confirmed on the date it was last checked.
        if (e.checked > points[points.length - 1][0]) points.push([e.checked, hist[hist.length - 1].value]);
        res.series.set(c, {
          points,
          source: `${e.central_bank} press release (hand-maintained)`,
          sourceUrl: hist[hist.length - 1].source_url,
          lag: { kind: "daily", businessDays: 0 },
          label: e.rate_name,
        });
      }
      return res;
    } catch (e) {
      return failAll(currencies, `manual file: ${(e as Error).message}`);
    }
  },
};
