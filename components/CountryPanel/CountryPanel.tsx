"use client";
/**
 * Country panel (SPEC.md §5, look per §10): opens on the right in place of the settings panel, in
 * the same translucent glass style. Renders lib/panel.ts's model, section by section, in order.
 */
import Link from "next/link";
import { fmtDate } from "@/lib/format";
import type { Driving, PanelModel, PanelRow } from "@/lib/panel";
import CopyLink from "./CopyLink";
import Sparkline from "./Sparkline";

/** On phones the panel covers the bottom of the screen, up to this share of its height. */
export const PHONE_PANEL_HEIGHT = 0.6;

const ARROW = { 1: "▲", [-1]: "▼", 0: "■" } as const;

function Label({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-baseline justify-between gap-2">
      <h3 className="text-[10px] font-medium uppercase tracking-[0.14em] text-[#8A9099]/80">{children}</h3>
      {right && <span className="text-[10px] text-[#8A9099]">{right}</span>}
    </div>
  );
}

function StaleTag({ reason }: { reason: string }) {
  return (
    <span title={reason} className="ml-1.5 rounded-sm border border-amber-400/30 bg-amber-400/[0.08] px-1 py-px align-middle text-[9px] font-medium uppercase tracking-wide text-amber-200">
      stale
    </span>
  );
}

function Row({ r, mono = true }: { r: PanelRow; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1">
      <div className="shrink-0 whitespace-nowrap text-[12px] text-[#9aa0a9]">{r.label}</div>
      <div className="min-w-0 flex-1 text-right">
        <div className={`${mono && !r.missing ? "font-mono" : ""} text-[12.5px] ${r.missing ? "text-[#8A9099]" : "text-[#e6e9ee]"}`}>
          {r.sign !== undefined && !r.missing && <span className="mr-1 text-[9px]">{ARROW[r.sign]}</span>}
          {r.value}
          {r.stale && <StaleTag reason={r.stale} />}
        </div>
        {r.sub && <div className="text-[10.5px] leading-snug text-[#8A9099]">{r.sub}</div>}
        {r.stale && <div className="mt-0.5 text-[10px] leading-snug text-amber-200/80">{r.stale}</div>}
      </div>
    </div>
  );
}

/** The AI-written summary (SPEC.md §7): dated, sourced and labelled, amber once it is over a week old. */
function DrivingSection({ d }: { d: Driving }) {
  if (!d.available)
    return (
      <Section>
        <Label>What’s driving it</Label>
        <p className="text-[11.5px] leading-relaxed text-[#8A9099]">{d.note}</p>
      </Section>
    );
  return (
    <Section>
      <Label right={`Updated ${d.updated}`}>What’s driving it</Label>
      {d.outdated && (
        <div className="mb-2 rounded-sm border border-amber-400/30 bg-amber-400/[0.08] px-2 py-1 text-[10.5px] text-amber-200">May be out of date: this was written on {d.updated}.</div>
      )}
      {d.noFreshNews && <div className="mb-2 text-[10.5px] text-[#8A9099]">No major news in the last 30 days; this is the latest context.</div>}
      <p className="text-[12.5px] leading-relaxed text-[#dfe3e8]">{d.summary}</p>
      <ul className="mt-3 space-y-2.5">
        {d.drivers.map((x) => (
          <li key={x.text} className="border-l border-white/15 pl-2.5">
            <p className="text-[12px] leading-relaxed text-[#c9ced6]">{x.text}</p>
            <div className="mt-0.5 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10.5px]">
              {x.sources.map((s) => (
                <a key={s.url} href={s.url} title={s.title} aria-label={`Source: ${s.title}, ${s.site} (opens in a new tab)`} target="_blank" rel="noopener noreferrer" className="text-[#8A9099] underline decoration-white/20 underline-offset-2 hover:text-[#e6e9ee]">
                  {s.site}
                </a>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <dl className="mt-3 space-y-2 text-[12px] leading-relaxed text-[#c9ced6]">
        <div>
          <dt className="text-[10.5px] text-[#8A9099]">Watch next</dt>
          <dd>{d.watchNext}</dd>
        </div>
        {d.deskView && (
          <div>
            <dt className="text-[10.5px] text-[#8A9099]">Desk view</dt>
            <dd>{d.deskView}</dd>
          </div>
        )}
      </dl>
      <p className="mt-2.5 text-[10.5px] leading-snug text-[#8A9099]">
        Written by AI (Claude) from the linked sources{d.numbersFrom ? `, using this site’s numbers from ${d.numbersFrom}` : " and the numbers on this page"}. It can be wrong, and it isn’t investment advice.
      </p>
    </Section>
  );
}

function Section({ children }: { children: React.ReactNode }) {
  return <section className="border-t border-white/[0.07] px-4 py-3">{children}</section>;
}

export default function CountryPanel({ model: m, path, onClose, isPhone, globeDate }: { model: PanelModel; path: string; onClose: () => void; isPhone: boolean; /** The past date the globe is showing (time slider), if any. */ globeDate: string | null }) {
  const h = m.header;
  return (
    <aside
      aria-label={`${h.place}: ${h.currency}`}
      style={isPhone ? { maxHeight: `${PHONE_PANEL_HEIGHT * 100}dvh` } : undefined}
      className={
        isPhone
          ? "absolute inset-x-0 bottom-0 z-30 overflow-y-auto rounded-t-xl border-t border-white/10 bg-[#0A0B0D]/90 backdrop-blur-md"
          : "absolute bottom-3 right-3 top-3 z-20 w-[316px] overflow-y-auto rounded-lg border border-white/10 bg-[#0A0B0D]/70 backdrop-blur-md"
      }
    >
      {/* 1. Header */}
      <header className="px-4 pb-3 pt-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[15px] leading-tight text-white">
              {h.place}
              {h.euroMember && h.place !== "Euro area" && <span className="text-[#8A9099]"> · euro area</span>}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-[#9aa0a9]">
              <span>{h.currency}</span>
              <span className="font-mono text-[#c9ced6]">{h.code}</span>
              {h.pair && <span className="font-mono">· {h.pair}</span>}
              {h.ndf && <span className="rounded-sm border border-white/15 px-1 text-[9.5px] uppercase tracking-wide text-[#c9ced6]">NDF</span>}
            </div>
            {h.ndfNote && <div className="mt-1 text-[10.5px] leading-snug text-[#8A9099]">{h.ndfNote}</div>}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <CopyLink key={path} path={path} />
            <button type="button" onClick={onClose} aria-label="Close country panel" className="rounded px-1 text-[18px] leading-none text-[#8A9099] hover:text-white">
              ×
            </button>
          </div>
        </div>
        {globeDate && (
          <p className="mt-2.5 rounded-sm border border-white/15 bg-white/[0.04] px-2 py-1 text-[10.5px] leading-snug text-[#c9ced6]">The globe is showing {fmtDate(globeDate)}. This panel always has the latest numbers.</p>
        )}
      </header>

      {/* 2. Spot */}
      <Section>
        <Label right={m.spot.level.asOf ? `as of ${fmtDate(m.spot.level.asOf)}` : undefined}>Spot</Label>
        {m.spot.level.missing ? (
          <div className="text-[12px] text-[#8A9099]">{m.spot.level.sub}</div>
        ) : (
          <>
            <div className="font-mono text-[22px] leading-none text-white">
              {m.spot.level.value}
              {m.spot.level.stale && <StaleTag reason={m.spot.level.stale} />}
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {m.spot.moves.map((mv) => (
                <div key={mv.label} className="rounded-md border border-white/[0.06] bg-white/[0.02] px-2 py-1.5">
                  <div className="text-[10px] text-[#8A9099]">{mv.label}</div>
                  <div className="font-mono text-[12px] text-[#e6e9ee]">
                    {!mv.missing && mv.sign !== undefined && <span className="mr-0.5 text-[8.5px]">{ARROW[mv.sign]}</span>}
                    {mv.value}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-1 text-[10px] text-[#8A9099]/80">Positive = the currency strengthened vs USD.</div>
            {m.spot.pairLabel && m.spot.history.length > 1 && (
              <div className="mt-6">
                <Sparkline data={m.spot.history} pair={m.spot.pairLabel} />
              </div>
            )}
          </>
        )}
      </Section>

      {/* 3. Rates */}
      <Section>
        <Label>Rates</Label>
        {m.rates.map((r) => (
          <Row key={r.label} r={r} mono={r.label !== "Central bank"} />
        ))}
      </Section>

      {/* 4. Carry and forwards */}
      <Section>
        <Label right={m.carry.label}>Carry and forwards</Label>
        <Row r={m.carry.differential} />
        {m.carry.forwards.map((r) => (
          <Row key={r.label} r={r} />
        ))}
        <p className="mt-1.5 text-[10.5px] leading-snug text-[#8A9099]">{m.carry.note}</p>
        <div className="mt-2 space-y-1 text-[11.5px]">
          {h.pair && (
            <Link href={`/calculator?pair=${h.code}`} className="block w-fit py-0.5 text-[#dfe3e8] underline decoration-white/25 underline-offset-2 hover:text-white">
              Change the spot or rates in the calculator
            </Link>
          )}
          <Link href={`/compare?a=${h.code}`} className="block w-fit py-0.5 text-[#dfe3e8] underline decoration-white/25 underline-offset-2 hover:text-white">
            Compare {h.code} with another currency
          </Link>
        </div>
      </Section>

      {/* 5. Macro snapshot */}
      <Section>
        <Label>Macro snapshot</Label>
        {m.macro.map((r) => (
          <Row key={r.label} r={r} />
        ))}
      </Section>

      {/* 6. What's driving it */}
      <DrivingSection d={m.driving} />

      {/* 7. On deck */}
      <Section>
        <Label>On deck</Label>
        {m.onDeck.map((r) => (
          <Row key={r.label} r={r} />
        ))}
      </Section>

      {/* 8. Data footer */}
      <Section>
        <Label>Data</Label>
        <ul className="space-y-1.5">
          {m.footer.map((f) => (
            <li key={f.label} className="text-[10.5px] leading-snug text-[#8A9099]">
              <span className="text-[#9aa0a9]">{f.label}</span> · {f.url ? (
                <a href={f.url} target="_blank" rel="noopener noreferrer" className="underline decoration-white/20 underline-offset-2 hover:text-[#c9ced6]">
                  {f.source}
                </a>
              ) : (
                f.source
              )}{" "}
              · <span className="font-mono">{f.asOf}</span>
            </li>
          ))}
        </ul>
      </Section>
    </aside>
  );
}
