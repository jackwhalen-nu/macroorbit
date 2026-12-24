"use client";
/** The comparison page: two pickers, the rate between them, the past year, and the numbers side by side. */
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type ReactNode, useMemo, useState } from "react";
import { type Cell, compareTable, crossRate, crossUnit, performance, readPair, takeaways } from "@/lib/compare";
import { fmtDate, fmtSigned, fmtSpot } from "@/lib/format";
import type { GCurrency } from "@/lib/globe-data";
import CompareChart, { SERIES } from "./CompareChart";

const Card = ({ className = "", children }: { className?: string; children: ReactNode }) => <section className={`rounded-lg border border-white/10 bg-[#0f1013] p-4 sm:p-5 ${className}`}>{children}</section>;
const Dot = ({ side }: { side: 0 | 1 }) => <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: SERIES[side] }} />;
const STALE = "rounded-sm border border-amber-400/30 bg-amber-400/[0.08] px-1 text-[9.5px] uppercase tracking-wide text-amber-200";
const LINK = "text-[#dfe3e8] underline decoration-white/25 underline-offset-[3px] hover:text-white";

function Picker({ side, value, currencies, onPick }: { side: 0 | 1; value: string; currencies: GCurrency[]; onPick: (code: string) => void }) {
  return (
    <label className="block min-w-0 flex-1">
      <span className="mb-1.5 flex items-center gap-2 text-[13px] text-[#e6e9ee]">
        <Dot side={side} />
        {side === 0 ? "First currency" : "Second currency"}
      </span>
      <span className="relative block">
        <select value={value} onChange={(e) => onPick(e.target.value)} className="w-full cursor-pointer appearance-none truncate rounded-md border border-white/10 bg-white/[0.03] py-2 pl-3 pr-9 text-[16px] text-[#e6e9ee] focus:border-white/30 focus:outline-none sm:text-[14px]">
          {currencies.map((c) => (
            <option key={c.code} value={c.code} className="bg-[#0A0B0D]">
              {c.code}, {c.name}
            </option>
          ))}
        </select>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#8A9099]">
          <path d="m2.5 4.5 3.5 3.5 3.5-3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </span>
    </label>
  );
}

function Value({ c }: { c: Cell }) {
  return (
    <td className="py-2 pl-2 text-right align-top sm:pl-4">
      <span className={c.missing ? "text-[#8A9099]" : `${c.words ? "" : "font-mono"} text-[#e6e9ee]`}>{c.value}</span>
      {(c.sub || c.asOf || c.stale) && (
        <span className="mt-0.5 block text-[10.5px] leading-snug text-[#8A9099] sm:text-[11px]">
          {[c.sub, c.asOf ? fmtDate(c.asOf) : null].filter(Boolean).join(" · ")} {c.stale && <span className={STALE}>stale</span>}
        </span>
      )}
    </td>
  );
}

export default function Compare({ currencies, today, pages }: { currencies: GCurrency[]; today: string; pages: Record<string, { slug: string; name: string }> }) {
  const params = useSearchParams();
  const [[codeA, codeB], setPair] = useState(() => readPair(params.get("a"), params.get("b"), currencies));
  const pick = (a: string, b: string) => {
    setPair([a, b]);
    window.history.replaceState(null, "", `?a=${a}&b=${b}`); // so the link can be shared
  };
  const { a, b, cross, perf, points, table } = useMemo(() => {
    const [a, b] = [codeA, codeB].map((code) => currencies.find((c) => c.code === code)!);
    const cross = crossRate(a, b);
    const perf = performance(a, b);
    return { a, b, cross, perf, points: takeaways(a, b, cross, perf), table: compareTable(a, b, today) };
  }, [codeA, codeB, currencies, today]);

  const unit = cross ? crossUnit(cross.rate) : 1;
  const both = [a, b];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        {/* Choosing the currency on the other side swaps the two. */}
        <Picker side={0} value={codeA} currencies={currencies} onPick={(c) => pick(c, c === codeB ? codeA : codeB)} />
        <button type="button" onClick={() => pick(codeB, codeA)} aria-label="Swap the two currencies" className="flex h-[38px] items-center justify-center gap-2 rounded-md border border-white/10 px-3 text-[13px] text-[#c9ced6] hover:border-white/30 hover:text-white">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden className="rotate-90 sm:rotate-0">
            <path d="M1.5 4.5h10m-2.6-2.7 2.7 2.7-2.7 2.7M12.500 9.500h-10m2.600-2.700-2.700 2.700 2.700 2.700" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Swap
        </button>
        <Picker side={1} value={codeB} currencies={currencies} onPick={(c) => pick(c === codeA ? codeB : codeA, c)} />
      </div>

      <div className="grid gap-6 md:grid-cols-[290px_minmax(0,1fr)]">
        <Card>
          <h2 className="text-[12px] text-[#8A9099]">The rate between them{cross && `, ${fmtDate(cross.asOf)}`}</h2>
          {cross ? (
            <>
              <p className="mt-1.5 text-[14px] text-[#c9ced6]">
                {unit.toLocaleString("en-US")} {a.code} ={" "}
                <span className="block font-mono text-[32px] leading-tight text-white">
                  {fmtSpot(cross.rate * unit)} <span className="text-[17px] text-[#c9ced6]">{b.code}</span>
                </span>
                {cross.stale && <span className={STALE}>stale</span>}
              </p>
              {cross.forwards ? (
                <dl className="mt-4 space-y-1.5 border-t border-white/[0.07] pt-3 text-[12.5px]">
                  <div className="mb-2 text-[11.5px] text-[#8A9099]">Theoretical forwards {cross.forwardsStale && <span className={STALE}>stale</span>}</div>
                  {([["3m", "3 months"], ["12m", "12 months"]] as const).map(([k, label]) => {
                    const f = cross.forwards![k];
                    return (
                      <div key={k} className="flex items-baseline justify-between gap-3">
                        <dt>{label}</dt>
                        <dd className="font-mono text-[#e6e9ee]">
                          {fmtSpot(f.rate * unit)} <span className="text-[#8A9099]">{fmtSigned(f.gapPct, 1, "%")}</span>
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              ) : (
                <p className="mt-4 border-t border-white/[0.07] pt-3 text-[12.5px]">No forward: it needs both policy rates.</p>
              )}
            </>
          ) : (
            <p className="mt-2">No rate: one of the two has no spot rate on file.</p>
          )}
        </Card>

        <Card>
          <h2 className="sr-only">What stands out</h2>
          <dl className="space-y-3 text-[13.5px]" aria-live="polite">
            {points.map((p) => (
              <div key={p.title} className="sm:grid sm:grid-cols-[104px_minmax(0,1fr)] sm:gap-3">
                <dt className="text-[#e6e9ee]">{p.title}</dt>
                <dd>{p.text}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>

      {perf && (
        <Card>
          <CompareChart key={`${codeA}-${codeB}`} perf={perf} codes={[codeA, codeB]} />
        </Card>
      )}

      <Card>
        <h2 className="sr-only">Side by side</h2>
        <table className="w-full table-fixed text-[12.5px] sm:text-[13px]">
          <colgroup>
            <col className="w-[28%] sm:w-[30%]" />
            <col />
            <col />
            <col className="w-[18%] sm:w-[20%]" />
          </colgroup>
          <thead className="text-[12.5px]">
            <tr>
              <td />
              {both.map((c, i) => (
                <th key={c.code} scope="col" className="pb-2 pl-2 text-right font-normal text-[#e6e9ee] sm:pl-4">
                  <span className="inline-flex items-center gap-1.5">
                    <Dot side={i as 0 | 1} />
                    {c.code}
                  </span>
                </th>
              ))}
              <th scope="col" className="pb-2 pl-2 text-right font-normal text-[#8A9099] sm:pl-4">
                Gap
              </th>
            </tr>
          </thead>
          {table.map((s) => (
            <tbody key={s.title}>
              <tr>
                <th scope="rowgroup" colSpan={4} className="border-t border-white/15 pb-1 pt-4 text-left text-[14px] font-normal text-white">
                  {s.title}
                </th>
              </tr>
              {s.rows.map((r) => (
                <tr key={r.label} className="border-t border-white/[0.07]">
                  <th scope="row" className="py-2 text-left align-top font-normal leading-snug">
                    {r.label}
                    {r.note && <span className="mt-0.5 block text-[11px] text-[#8A9099]">{r.note}</span>}
                  </th>
                  <Value c={r.a} />
                  <Value c={r.b} />
                  <td className="py-2 pl-2 text-right align-top font-mono text-[#c9ced6] sm:pl-4">{r.gap?.replace(" pp", "")}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
        <p className="mt-4 border-t border-white/[0.07] pt-4 text-[12px] text-[#8A9099]">
          Gap is {a.code} minus {b.code}, in percentage points. “Stale” means a newer number is due but hasn’t reached this site yet. The source of each number, and why one may be missing, is in the country’s panel on the globe.
        </p>
      </Card>

      <nav aria-label="More on these two" className="flex flex-wrap gap-x-6 gap-y-2 text-[13px]">
        {both.map((c) => (
          <Link key={c.code} href={`/${pages[c.code].slug}`} className={LINK}>
            {pages[c.code].name} on the globe
          </Link>
        ))}
        {both.filter((c) => c.pair).map((c) => (
          <Link key={c.code} href={`/calculator?pair=${c.code}`} className={LINK}>
            {c.pair} in the calculator
          </Link>
        ))}
      </nav>
    </div>
  );
}
