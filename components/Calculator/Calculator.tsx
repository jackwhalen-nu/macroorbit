"use client";
/** The forward calculator: inputs on the left, the live result, chart and working on the right. */
import { useSearchParams } from "next/navigation";
import { type ReactNode, useId, useState } from "react";
import { BASES, type Basis, CALC_TENORS, type CalcInput, type CalcPair, DEFAULT_BASIS, MAX_MONTHS, RATE_LIMITS, calcForward, daysTo, parseRate, parseSpot, plain, tenorDate } from "@/lib/calculator";
import { addDays, daysBetween } from "@/lib/dates";
import { forwardPoints } from "@/lib/forwards";
import { fmtDate, fmtSigned, fmtSpot } from "@/lib/format";
import ForwardChart from "./ForwardChart";

type When = { months: number } | { date: string };
const DEFAULT_WHEN: When = { months: 3 };

const pointsText = (v: number, pip: number) => fmtSigned(v, pip >= 1 ? 2 : Math.abs(v) >= 1000 ? 0 : 1);
/** One digit more than the inputs, so the points line adds up as written. */
const exact = (v: number) => String(Number(v.toPrecision(7)));
const FIELD = "w-full rounded-md border border-white/10 bg-white/[0.03] text-[16px] text-[#e6e9ee] focus:border-white/30 focus:outline-none sm:text-[14px]";

const Num = ({ children }: { children: ReactNode }) => <span className="font-mono text-[#e6e9ee]">{children}</span>;
const Card = ({ className = "", children }: { className?: string; children: ReactNode }) => <div className={`rounded-lg border border-white/10 bg-[#0f1013] p-4 sm:p-5 ${className}`}>{children}</div>;

const Stale = () => <span className="ml-1.5 rounded-sm border border-amber-400/30 bg-amber-400/[0.08] px-1 text-[9.5px] uppercase tracking-wide text-amber-200">stale</span>;

/** A number box with − / + buttons, the site's own number underneath, and a way back to it. */
function NumberField({ label, unit, value, onChange, step, stepLabel, valid, error, input, basis, onBasis }: { label: string; unit?: string; value: string; onChange: (v: string) => void; step: number; stepLabel: string; valid: number | null; error: string; input: CalcInput; basis?: Basis; onBasis?: (b: Basis) => void }) {
  const id = useId();
  const original = input.v === null ? "" : plain(input.v);
  const edited = value !== original;
  const nudge = (dir: 1 | -1) => valid !== null && onChange(plain(Number((valid + dir * step).toFixed(6))));
  const button = "w-10 shrink-0 rounded-md border border-white/10 text-[16px] text-[#c9ced6] hover:border-white/30 disabled:opacity-40";
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-[13px] text-[#e6e9ee]">
          {label}
        </label>
        {basis && onBasis && (
          <div role="radiogroup" aria-label={`${label}: days in the year`} className="flex text-[11px]">
            {BASES.map((b) => (
              <button key={b} type="button" role="radio" aria-checked={basis === b} onClick={() => onBasis(b)} className={`rounded px-1.5 py-1 font-mono ${basis === b ? "bg-white/15 text-white" : "text-[#8A9099] hover:text-[#c9ced6]"}`}>
                /{b}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="flex gap-1.5">
        <button type="button" onClick={() => nudge(-1)} disabled={valid === null} aria-label={`Lower ${label} by ${stepLabel}`} className={button}>
          −
        </button>
        <div className="relative min-w-0 flex-1">
          <input id={id} type="text" inputMode="decimal" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={valid === null} aria-describedby={`${id}-note`} className={`${FIELD} px-3 py-2 font-mono ${valid === null && value.trim() ? "border-amber-400/50" : ""}`} />
          {unit && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-[#8A9099]">{unit}</span>}
        </div>
        <button type="button" onClick={() => nudge(1)} disabled={valid === null} aria-label={`Raise ${label} by ${stepLabel}`} className={button}>
          +
        </button>
      </div>
      <div id={`${id}-note`} className="mt-1.5 text-[11.5px] leading-snug text-[#8A9099]">
        {valid === null && value.trim() ? (
          <span className="text-amber-200">{error}</span>
        ) : input.v === null ? (
          <>No number on this site{input.missing ? `: ${input.missing}` : ""}. Type one to use.</>
        ) : (
          <>
            Site: <span className="font-mono">{original}{unit}</span>, {fmtDate(input.asOf)}
            {input.stale && <Stale />}
          </>
        )}
        {edited && input.v !== null && (
          <button type="button" onClick={() => onChange(original)} className="ml-2 text-[#dfe3e8] underline decoration-white/25 underline-offset-2 hover:text-white">
            Reset
          </button>
        )}
      </div>
    </div>
  );
}

export default function Calculator({ pairs }: { pairs: CalcPair[] }) {
  const asked = useSearchParams().get("pair")?.toUpperCase();
  const [code, setCode] = useState(() => (pairs.find((p) => p.code === asked) ?? pairs.find((p) => p.code === "BRL") ?? pairs[0]).code);
  const [when, setWhen] = useState<When>(DEFAULT_WHEN);
  return (
    <PairCalculator
      key={code} // a new pair starts from its own numbers
      pair={pairs.find((p) => p.code === code)!}
      pairs={pairs}
      onPair={(c) => {
        setCode(c);
        window.history.replaceState(null, "", `?pair=${c}`); // so the link can be shared
      }}
      when={when}
      onWhen={setWhen}
    />
  );
}

function PairCalculator({ pair: p, pairs, onPair, when, onWhen }: { pair: CalcPair; pairs: CalcPair[]; onPair: (code: string) => void; when: When; onWhen: (w: When) => void }) {
  const start = (x: CalcInput) => (x.v === null ? "" : plain(x.v));
  const [spotText, setSpot] = useState(start(p.spot));
  const [baseText, setBase] = useState(start(p.baseRate));
  const [quoteText, setQuote] = useState(start(p.quoteRate));
  const [baseBasis, setBaseBasis] = useState<Basis>(DEFAULT_BASIS);
  const [quoteBasis, setQuoteBasis] = useState<Basis>(DEFAULT_BASIS);

  const spot = parseSpot(spotText);
  const basePct = parseRate(baseText);
  const quotePct = parseRate(quoteText);
  const date = "date" in when ? when.date : tenorDate(p.from, when.months);
  const days = daysTo(p.from, date);
  const maxDate = tenorDate(p.from, MAX_MONTHS);
  const maxDays = daysBetween(p.from, maxDate);

  const inputs = spot !== null && basePct !== null && quotePct !== null ? { spot, basePct, quotePct, baseBasis, quoteBasis, pip: p.pip } : null;
  const at = (d: number) => calcForward({ ...inputs!, days: d });
  const site = p.spot.v !== null && p.baseRate.v !== null && p.quoteRate.v !== null ? { spot: p.spot.v, basePct: p.baseRate.v, quotePct: p.quoteRate.v, pip: p.pip } : null;
  const siteAt = (d: number) => calcForward({ ...site!, days: d });
  const changed = !!inputs && !!site && (spot !== site.spot || basePct !== site.basePct || quotePct !== site.quotePct || baseBasis !== DEFAULT_BASIS || quoteBasis !== DEFAULT_BASIS);

  const r = inputs && days !== null ? at(days) : null;
  const siteR = changed && days !== null ? siteAt(days) : null;
  // A forward built on an old number is old too, until that number is replaced.
  const usesStale = (p.spot.stale && spot === p.spot.v) || (p.baseRate.stale && basePct === p.baseRate.v) || (p.quoteRate.stale && quotePct === p.quoteRate.v);
  const reset = () => {
    setSpot(start(p.spot));
    setBase(start(p.baseRate));
    setQuote(start(p.quoteRate));
    setBaseBasis(DEFAULT_BASIS);
    setQuoteBasis(DEFAULT_BASIS);
  };
  const needs = days === null ? "a date" : spot === null ? "a spot rate" : quotePct === null ? `the ${p.quote} rate` : `the ${p.base} rate`;
  const weaker = r && Math.abs(r.points) >= 0.05 ? (r.points > 0 ? p.quote : p.base) : null;
  const weakerHasHigherRate = weaker !== null && inputs !== null && (weaker === p.quote ? inputs.quotePct > inputs.basePct : inputs.basePct > inputs.quotePct);
  const pts = (v: number) => pointsText(v, p.pip);
  const rateError = `Enter a rate between ${RATE_LIMITS.min} and ${RATE_LIMITS.max}, like 4.25`;
  const spotStep = p.spot.v ? Number((p.spot.v * 0.01).toPrecision(2)) : 0.01;

  return (
    // On phones the two columns dissolve into one list, so the result can sit between the date and the rates.
    <div className="flex flex-col gap-4 md:grid md:grid-cols-[290px_minmax(0,1fr)] md:items-start md:gap-6">
      <div className="contents md:block md:space-y-6">
        <div className="order-1 space-y-4">
          <div>
            <label htmlFor="calc-pair" className="mb-1.5 block text-[13px] text-[#e6e9ee]">
              Currency pair
            </label>
            <div className="relative">
              <select id="calc-pair" value={p.code} onChange={(e) => onPair(e.target.value)} className={`${FIELD} cursor-pointer appearance-none py-2 pl-3 pr-9`}>
                {pairs.map((x) => (
                  <option key={x.code} value={x.code} className="bg-[#0A0B0D]">
                    {x.pair}, {x.name}
                  </option>
                ))}
              </select>
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#8A9099]">
                <path d="m2.5 4.5 3.5 3.5 3.5-3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
              </svg>
            </div>
          </div>
          <div>
            <label htmlFor="calc-date" className="mb-1.5 block text-[13px] text-[#e6e9ee]">
              Forward date
            </label>
            <div className="mb-1.5 flex rounded-md border border-white/10 bg-white/[0.03] p-[3px]">
              {CALC_TENORS.map((m) => {
                const on = date === tenorDate(p.from, m);
                return (
                  <button key={m} type="button" aria-pressed={on} aria-label={`${m} month${m > 1 ? "s" : ""}`} onClick={() => onWhen({ months: m })} className={`flex-1 rounded-[5px] py-1.5 font-mono text-[12px] ${on ? "bg-white/15 text-white" : "text-[#8A9099] hover:text-[#c9ced6]"}`}>
                    {m}M
                  </button>
                );
              })}
            </div>
            <input id="calc-date" type="date" value={date} min={addDays(p.from, 1)} max={maxDate} onChange={(e) => onWhen({ date: e.target.value })} aria-describedby="calc-date-note" className={`${FIELD} px-3 py-2 font-mono [color-scheme:dark]`} />
            <div id="calc-date-note" className="mt-1.5 text-[11.5px] leading-snug text-[#8A9099]">
              {days === null ? (
                <span className="text-amber-200">
                  Pick a date from {fmtDate(addDays(p.from, 1))} to {fmtDate(maxDate)}
                </span>
              ) : (
                <>
                  <span className="font-mono">{days}</span> {days === 1 ? "day" : "days"} from the spot rate’s date, {fmtDate(p.from)}
                </>
              )}
            </div>
          </div>
        </div>

        <div className="order-3 space-y-4 border-t border-white/[0.07] pt-5">
          <NumberField label={`Spot, ${p.pair}`} value={spotText} onChange={setSpot} step={spotStep} stepLabel="about 1%" valid={spot} error={`Enter a number above 0, like ${p.spot.v === null ? "1.25" : plain(p.spot.v)}`} input={p.spot} />
          <NumberField label={`${p.quote} interest rate`} unit="%" value={quoteText} onChange={setQuote} step={0.25} stepLabel="0.25" valid={quotePct} error={rateError} input={p.quoteRate} basis={quoteBasis} onBasis={setQuoteBasis} />
          <NumberField label={`${p.base} interest rate`} unit="%" value={baseText} onChange={setBase} step={0.25} stepLabel="0.25" valid={basePct} error={rateError} input={p.baseRate} basis={baseBasis} onBasis={setBaseBasis} />
          <p className="text-[11.5px] leading-snug text-[#8A9099]">The + and − buttons move rates by 25 basis points. /360 and /365 set the days in the year for that rate.</p>
        </div>
      </div>

      <div className="contents md:block md:space-y-6">
        <Card className="sticky top-2 z-20 order-2 shadow-[0_8px_24px_#0A0B0D] md:static md:shadow-none">
          <div aria-live="polite">
            <div className="flex items-start justify-between gap-3 text-[12px] text-[#8A9099]">
              <span>
                Theoretical {p.pair} forward{days !== null && <>, {fmtDate(date)}</>}
                {r && usesStale && <Stale />}
              </span>
              {changed && (
                <button type="button" onClick={reset} className="shrink-0 text-[#dfe3e8] underline decoration-white/25 underline-offset-2 hover:text-white">
                  Reset all
                </button>
              )}
            </div>
            {r ? (
              <>
                <div className="mt-1.5 flex flex-wrap items-baseline gap-x-5 gap-y-1 font-mono">
                  <span className="text-[30px] leading-tight text-white sm:text-[38px]">{fmtSpot(r.outright)}</span>
                  <span className="text-[17px] text-[#e6e9ee] sm:text-[20px]">
                    {pts(r.points)} <span className="font-sans text-[13px] text-[#8A9099]">points</span>
                  </span>
                </div>
                <div className="mt-1 text-[12.5px]">
                  {siteR ? (
                    <>
                      <Num>{pts(forwardPoints(siteR.outright, r.outright, p.pip))}</Num> points from the site’s <Num>{fmtSpot(siteR.outright)}</Num>
                    </>
                  ) : (
                    <>
                      <Num>{fmtSigned(r.premiumPct, 2, "%")}</Num> from spot, or <Num>{fmtSigned(r.annualPct, 2, "%")}</Num> a year
                    </>
                  )}
                </div>
              </>
            ) : (
              <p className="mt-2 text-[15px] text-[#c9ced6]">Enter {needs} to see the forward.</p>
            )}
          </div>
        </Card>

        {inputs && (
          <div className="order-4 space-y-6">
            <Card>
              <ForwardChart
                pair={p.pair}
                maxDays={maxDays}
                selectedDays={days}
                ticks={[{ days: 0, label: "Spot" }, ...[3, 6, 9, 12].map((m) => ({ days: daysBetween(p.from, tenorDate(p.from, m)), label: `${m}M` }))]}
                yours={(d) => at(d).outright}
                site={changed ? (d) => siteAt(d).outright : null}
                dateOf={(d) => addDays(p.from, d)}
                pointsText={(d) => pts(at(d).points)}
              />
              <table className="mt-5 w-full text-right text-[12.5px]">
                <thead className="text-[11.5px] text-[#8A9099]">
                  <tr>
                    <th scope="col" className="pb-1.5 text-left font-normal">Date</th>
                    <th scope="col" className="pb-1.5 font-normal">Forward</th>
                    <th scope="col" className="pb-1.5 font-normal">Points</th>
                    <th scope="col" className="pb-1.5 font-normal">Yearly gap</th>
                  </tr>
                </thead>
                <tbody className="font-mono text-[#c9ced6]">
                  {CALC_TENORS.map((m) => {
                    const d = tenorDate(p.from, m);
                    const x = at(daysBetween(p.from, d));
                    return (
                      <tr key={m} className={`border-t border-white/[0.07] ${d === date ? "text-white" : ""}`}>
                        <th scope="row" className="py-1.5 text-left font-normal">
                          {m}M{d === date && <span className="font-sans text-[11px] text-[#8A9099]"> selected</span>}
                        </th>
                        <td className="py-1.5">{fmtSpot(x.outright)}</td>
                        <td className="py-1.5">{pts(x.points)}</td>
                        <td className="py-1.5">{fmtSigned(x.annualPct, 2, "%")}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>

            {r && days !== null && (
              <Card className="space-y-3 text-[13.5px]">
                <h2 className="text-[14px] text-[#e6e9ee]">What it means</h2>
                <p>
                  {weaker
                    ? `${weaker} ${weakerHasHigherRate ? "has the higher rate, so it’s" : "is"} weaker in the forward than at spot.`
                    : "The two rates are about equal, so the forward sits at spot."}{" "}
                  {weaker && (
                    <>
                      The forward is <Num>{Math.abs(r.premiumPct).toFixed(2)}%</Num> {r.points > 0 ? "above" : "below"} spot, or <Num>{Math.abs(r.annualPct).toFixed(2)}%</Num> a year.
                    </>
                  )}
                </p>
                <p>
                  <span className="text-[#e6e9ee]">Break-even:</span> holding {p.code} at this rate beats holding USD only if {p.pair} ends {p.base === "USD" ? "below" : "above"} <Num>{fmtSpot(r.outright)}</Num> on {fmtDate(date)}, before trading costs.
                </p>
                <h2 className="border-t border-white/[0.07] pt-4 text-[14px] text-[#e6e9ee]">The working</h2>
                <div className="space-y-1.5 font-mono text-[12px] leading-relaxed text-[#c9ced6]">
                  <p>
                    Forward = {plain(inputs!.spot)} × (1 + {plain(inputs!.quotePct)}% × {days}/{quoteBasis}) ÷ (1 + {plain(inputs!.basePct)}% × {days}/{baseBasis}) = <span className="text-white">{exact(r.outright)}</span>
                  </p>
                  <p>
                    Points = ({exact(r.outright)} − {plain(inputs!.spot)}) ÷ {p.pip} = <span className="text-white">{pts(r.points)}</span>
                  </p>
                </div>
              </Card>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
