// About page (SPEC.md §10): what MacroOrbit is, how the theoretical forwards are computed, the data
// sources, and who built it. Built once at build time; every figure comes from data/snapshot.json.
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import Logo from "@/components/Logo";
import snapshotJson from "@/data/snapshot.json";
import summariesJson from "@/data/summaries.json";
import { type ForwardLine, forwardLine, sourceGroups, workedExample } from "@/lib/about";
import { fmtDate, fmtSigned, fmtSpot } from "@/lib/format";
import { yearFraction } from "@/lib/forwards";
import { linkPreview } from "@/lib/link-preview";
import { OVERLAYS } from "@/lib/overlays";
import { Snapshot, SummariesFile } from "@/lib/schema";

const description = "What MacroOrbit is, how its theoretical FX forwards are calculated from policy rates, and where every number comes from.";

export const metadata: Metadata = {
  title: "About · MacroOrbit",
  description,
  ...linkPreview({ title: "About MacroOrbit", description, url: "/about" }),
};

const GITHUB = "https://github.com/jackwhalen-nu";
const REPO = `${GITHUB}/macroorbit`;
const LINKEDIN = "https://www.linkedin.com/in/jack-whalen-53b719339";

/** Policy rates: at least two decimals, a third only when it is needed (4.125%). */
const pct = (v: number) => `${v.toFixed(Math.round(v * 1000) % 10 ? 3 : 2)}%`;
const pts = (v: number, pip: number) => fmtSigned(v, pip >= 1 ? 2 : Math.abs(v) >= 1000 ? 0 : 1);
/** Plain decimals without floating-point tails (13.75% → 0.1375). */
const dec = (v: number) => String(Number(v.toFixed(6)));

function Ext({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-[#dfe3e8] underline decoration-white/25 underline-offset-[3px] hover:text-white hover:decoration-white/60">
      {children}
    </a>
  );
}

function Block({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="border-t border-white/[0.07] py-9">
      <h2 id={id} className="mb-4 text-[17px] text-[#e6e9ee]">
        {title}
      </h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

const Num = ({ children }: { children: ReactNode }) => <span className="font-mono text-[#e6e9ee]">{children}</span>;

function Stale() {
  return <span className="rounded-sm border border-amber-400/30 bg-amber-400/[0.08] px-1 py-px font-sans text-[10px] uppercase tracking-wide text-amber-200">stale</span>;
}

/** F = S × (1 + i_quote × t) / (1 + i_base × t), drawn as a fraction. */
function Formula() {
  const i = (sub: string) => (
    <>
      <i>i</i>
      <sub className="text-[0.7em]">{sub}</sub>
    </>
  );
  return (
    <div role="math" aria-label="F equals S times, open bracket, 1 plus i quote times t, close bracket, divided by, open bracket, 1 plus i base times t, close bracket" className="flex items-center justify-center gap-3 rounded-lg border border-white/10 bg-white/[0.02] px-4 py-6 font-[STIX_Two_Text,Times_New_Roman,serif] text-[21px] text-[#e6e9ee]">
      <span aria-hidden>
        <i>F</i> = <i>S</i> ×
      </span>
      <span aria-hidden className="inline-flex flex-col text-center leading-snug">
        <span className="border-b border-white/40 px-2 pb-1">
          1 + {i("quote")} × <i>t</i>
        </span>
        <span className="px-2 pt-1">
          1 + {i("base")} × <i>t</i>
        </span>
      </span>
    </div>
  );
}

function Example({ x }: { x: ForwardLine }) {
  const t = yearFraction(x.m3.days);
  const higher = x.quotePct > x.basePct ? x.quote : x.base;
  const rows: [string, string][] = [
    [`Spot, ${x.pair}`, String(x.spot)],
    [`${x.quote} policy rate (quote)`, pct(x.quotePct)],
    [`${x.base} policy rate (base)`, pct(x.basePct)],
    ["Time, t", `${x.m3.days} ÷ 360 = ${dec(t)}`],
  ];
  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.02] p-4 sm:p-5">
      <h3 className="text-[13px] text-[#e6e9ee]">
        Worked example: {x.pair}, 3 months forward {x.stale && <Stale />}
      </h3>
      <p className="mt-0.5 text-[12px] text-[#8A9099]">Using this site’s numbers from {fmtDate(x.asOf)}</p>
      <dl className="mt-3 text-[13px]">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 border-t border-white/[0.06] py-1.5 first:border-t-0">
            <dt>{k}</dt>
            <dd className="font-mono text-[#e6e9ee]">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 border-t border-white/10 pt-3 font-mono text-[12.5px] leading-relaxed text-[#c9ced6]">
        F = {String(x.spot)} × (1 + {dec(x.quotePct / 100)} × {dec(t)}) ÷ (1 + {dec(x.basePct / 100)} × {dec(t)}) = <span className="text-white">{fmtSpot(x.m3.outright)}</span>
      </p>
      {x.quotePct !== x.basePct && (
        <p className="mt-3 text-[13px] leading-relaxed">
          {higher} has the higher rate, so it’s weaker in the forward than at spot. The gap is <Num>{pts(x.m3.points, x.pip)}</Num> forward points, where one point is <Num>{x.pip}</Num> {x.quote}.
        </p>
      )}
    </div>
  );
}

function Pairs({ lines }: { lines: ForwardLine[] }) {
  return (
    <table className="w-full text-right text-[13px]">
      <thead className="text-[12px] text-[#8A9099]">
        <tr>
          <th scope="col" className="pb-2 text-left font-normal">Pair</th>
          <th scope="col" className="pb-2 font-normal">Spot</th>
          <th scope="col" className="pb-2 font-normal">3 months</th>
          <th scope="col" className="pb-2 font-normal">12 months</th>
        </tr>
      </thead>
      <tbody className="font-mono text-[#e6e9ee]">
        {lines.map((l) => (
          <tr key={l.pair} className="border-t border-white/[0.07] align-top">
            <th scope="row" className="py-2 text-left font-normal">
              {l.pair}
              {l.stale && (
                <span className="block">
                  <Stale />
                </span>
              )}
            </th>
            <td className="py-2">{fmtSpot(l.spot)}</td>
            {[l.m3, l.m12].map((q) => (
              <td key={q.days} className="py-2">
                {fmtSpot(q.outright)}
                <span className="block text-[11.5px] text-[#8A9099]">{pts(q.points, l.pip)} pts</span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function About() {
  const snap = Snapshot.parse(snapshotJson);
  const summaries = SummariesFile.parse(summariesJson);
  const example = workedExample(snap);
  const pairs = ["BRL", "EUR", "JPY"].map((c) => forwardLine(snap, c)).filter((l) => l !== null);

  return (
    <div className="min-h-dvh bg-[#0A0B0D] text-[14px] leading-relaxed text-[#aab0b9]">
      <header className="mx-auto flex max-w-[720px] items-center justify-between px-5 py-5">
        <Link href="/" className="flex items-center gap-2" aria-label="MacroOrbit: open the globe">
          <Logo />
          <span className="text-[15px] lowercase tracking-wide text-[#e6e9ee]">macroorbit</span>
        </Link>
        <nav aria-label="Pages" className="flex gap-5 text-[13px]">
          <Link href="/" className="py-1 text-[#8A9099] hover:text-white">
            Globe
          </Link>
          <span aria-current="page" className="py-1 text-[#e6e9ee]">
            About
          </span>
        </nav>
      </header>

      <main className="mx-auto max-w-[720px] px-5 pb-16">
        <div className="pb-9 pt-10 sm:pt-14">
          <h1 className="text-balance text-[27px] leading-[1.2] tracking-[-0.01em] text-white sm:text-[34px]">How interest rates and exchange rates connect, on one globe</h1>
          <p className="mt-5 text-[15px] text-[#c9ced6]">
            MacroOrbit covers the G10 currencies and 20 emerging markets. When interest rates differ between two countries, the gap sets what you earn for holding one currency over the other and where the forward price sits. The globe lets you see that gap everywhere at once.
          </p>
          <p className="mt-3">
            Color the map by any of {OVERLAYS.length} measures, such as policy rate, real rate, carry or currency move. Click a country for its spot rate, last central bank decision, theoretical forwards, key economic figures and a short note on what’s driving the currency.
          </p>
          <Link href="/" className="mt-6 inline-block rounded-md border border-white/15 px-3.5 py-2 text-[13px] text-[#e6e9ee] hover:border-white/40 hover:text-white">
            Open the globe
          </Link>
        </div>

        <Block id="forwards" title="How the forwards are calculated">
          <p>
            A forward is a price agreed today for swapping two currencies on a later date. It isn’t a forecast. It comes from the interest rate gap between the two currencies, a rule called covered interest parity. If the forward didn’t offset that gap, you could borrow in one currency, lend in the other, lock in the exchange back and keep a risk-free profit.
          </p>
          <p>For a pair quoted base/quote, such as USD/BRL, where USD is the base and BRL is the quote:</p>
          <Formula />
          <ul className="space-y-1.5">
            <li>
              <i className="font-[STIX_Two_Text,Times_New_Roman,serif] text-[16px] text-[#e6e9ee]">F</i> is the forward and <i className="font-[STIX_Two_Text,Times_New_Roman,serif] text-[16px] text-[#e6e9ee]">S</i> is today’s spot rate.
            </li>
            <li>
              <i className="font-[STIX_Two_Text,Times_New_Roman,serif] text-[16px] text-[#e6e9ee]">i</i> is each currency’s central bank policy rate. The US rate is the midpoint of the Fed’s target range.
            </li>
            <li>
              <i className="font-[STIX_Two_Text,Times_New_Roman,serif] text-[16px] text-[#e6e9ee]">t</i> is the number of calendar days divided by 360.
            </li>
          </ul>
          {example && <Example x={example} />}
          {pairs.length > 1 && (
            <>
              <p className="pt-2">The rule works in both directions. In this calculation the currency with the higher rate is always weaker in the forward than at spot:</p>
              <Pairs lines={pairs} />
            </>
          )}
          <h3 className="pt-3 text-[14px] text-[#e6e9ee]">Why a real quote would differ</h3>
          <ul className="list-disc space-y-1.5 pl-4 marker:text-white/25">
            <li>Real forwards trade off market interest rates for the exact period, which already price in expected hikes and cuts. Policy rates don’t.</li>
            <li>Demand for dollar funding adds a further gap, called the cross-currency basis.</li>
            <li>Some currencies, such as BRL, INR and KRW, trade offshore as non-deliverable forwards (NDFs). Those prices can move away from onshore rates.</li>
            <li>This site uses a 360-day year for every currency. Some markets, including GBP and AUD, use 365.</li>
          </ul>
        </Block>

        <Block id="measures" title="How the other measures work">
          <dl className="space-y-3">
            {[
              ["Carry vs USD", "The policy rate minus the US policy rate: roughly what a year of holding the currency against the dollar earns, before any move in the exchange rate."],
              ["Real policy rate", "The policy rate minus the latest yearly inflation rate."],
              ["Inflation vs target", "The latest yearly inflation rate minus the central bank’s target, or the middle of its target range."],
              ["Currency move", "Positive always means the currency strengthened against the dollar. When USD/JPY rises, the yen shows a negative move."],
            ].map(([k, v]) => (
              <div key={k} className="sm:grid sm:grid-cols-[170px_1fr] sm:gap-4">
                <dt className="text-[#e6e9ee]">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </Block>

        <Block id="sources" title="Where the numbers come from">
          <p>Every number comes from a free public source, and an automatic job checks for new ones each weekday. Open any country to see the source and date behind each figure.</p>
          <dl>
            {sourceGroups(snap).map((g) => (
              <div key={g.label} className="border-t border-white/[0.07] py-3.5 sm:grid sm:grid-cols-[170px_1fr] sm:gap-4">
                <dt className="text-[#e6e9ee]">
                  {g.label}
                  <span className="block text-[12px] text-[#8A9099]">{g.updates}</span>
                </dt>
                <dd className="mt-1.5 space-y-1.5 sm:mt-0">
                  {g.uses.map((u) => (
                    <div key={u.name}>
                      {u.url ? <Ext href={u.url}>{u.name}</Ext> : <span className="text-[#dfe3e8]">{u.name}</span>}
                      <span className="text-[12.5px] text-[#8A9099]">
                        {" "}
                        <span className="font-mono">{u.codes.length > 3 ? u.codes.length : u.codes.join(", ")}</span>
                        {u.codes.length > 3 && " currencies"}
                        {u.note && `, ${u.note}`}
                      </span>
                      {u.members && (
                        <div className="mt-0.5 flex flex-wrap gap-x-3 text-[12.5px]">
                          {u.members.map((m) => (m.url ? <Ext key={m.name} href={m.url}>{m.name}</Ext> : <span key={m.name}>{m.name}</span>))}
                        </div>
                      )}
                    </div>
                  ))}
                  {g.missing.length > 0 && (
                    <div className="text-[12.5px] text-[#8A9099]">
                      No data for <span className="font-mono">{g.missing.join(", ")}</span>
                    </div>
                  )}
                </dd>
              </div>
            ))}
            <div className="border-t border-white/[0.07] py-3.5 sm:grid sm:grid-cols-[170px_1fr] sm:gap-4">
              <dt className="text-[#e6e9ee]">Entered by hand</dt>
              <dd className="mt-1.5 sm:mt-0">Inflation targets, central bank meeting dates and Taiwan’s policy rate, each taken from an official website and stored with its link.</dd>
            </div>
            <div className="border-t border-white/[0.07] py-3.5 sm:grid sm:grid-cols-[170px_1fr] sm:gap-4">
              <dt className="text-[#e6e9ee]">Map shapes</dt>
              <dd className="mt-1.5 sm:mt-0">
                <Ext href="https://www.naturalearthdata.com">Natural Earth</Ext>, public domain
              </dd>
            </div>
          </dl>
        </Block>

        <Block id="limits" title="What to watch for">
          <p>
            <span className="text-[#e6e9ee]">Old numbers are labeled.</span> If a source is down or late, the site keeps the last good number and marks it “stale” with its date. If there’s no number, it says “No data” and why.
          </p>
          <p>
            <span className="text-[#e6e9ee]">The “What’s driving it” notes are written by AI.</span> Claude drafts each one from news and central bank pages, which are linked. A script then checks the figures against this site’s data and the links against the pages it opened, and a second AI pass checks the claims. They can still be wrong.
          </p>
          <p>
            <span className="text-[#e6e9ee]">Prices aren’t live.</span> Spot rates are daily reference rates, not tradable quotes. Nothing here is investment advice.
          </p>
        </Block>

        <Block id="built-by" title="Built by Jack Whalen">
          <p>MacroOrbit is a personal, non-commercial project. The code, tests and data checks are public.</p>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            <li>
              <Ext href={LINKEDIN}>LinkedIn</Ext>
            </li>
            <li>
              <Ext href={GITHUB}>GitHub</Ext>
            </li>
            <li>
              <Ext href={REPO}>Source code</Ext>
            </li>
          </ul>
          <p className="pt-2 text-[12.5px] text-[#8A9099]">
            Numbers updated {fmtDate(snap.generated_at_utc)}. AI notes updated {fmtDate(summaries.generated_at_utc)}.
          </p>
        </Block>
      </main>
    </div>
  );
}
