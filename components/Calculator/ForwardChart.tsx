"use client";
/**
 * The forward for every date up to a year out (dataviz: one accent line, a dashed gray reference
 * line once something is changed, recessive grid, crosshair and tooltip). Labels are HTML placed by
 * percentage, so the text keeps its size when the chart stretches. The table below repeats the values.
 */
import { scaleLinear } from "d3-scale";
import { useRef, useState } from "react";
import { fmtDate, fmtSpot } from "@/lib/format";

const LINE = "#338ced"; // same slot as the spot sparkline
const SITE = "#8A9099";

export interface ChartTick {
  days: number;
  label: string;
}

export default function ForwardChart({ pair, maxDays, selectedDays, ticks, yours, site, dateOf, pointsText }: { pair: string; maxDays: number; selectedDays: number | null; ticks: ChartTick[]; yours: (days: number) => number; site: ((days: number) => number) | null; dateOf: (days: number) => string; pointsText: (days: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const N = 24;
  const xs = Array.from({ length: N + 1 }, (_, i) => (maxDays * i) / N);
  const all = [...xs.map(yours), ...(site ? xs.map(site) : [])];
  const [lo, hi] = [Math.min(...all), Math.max(...all)];
  const pad = Math.max((hi - lo) * 0.12, Math.abs(hi) * 0.0005); // equal rates give a flat line: keep some room
  const y = scaleLinear([lo - pad, hi + pad], [100, 0]);
  const yTicks = y.ticks(4);
  const yFmt = y.tickFormat(4, ",f");
  const path = (f: (d: number) => number) => xs.map((d, i) => `${i ? "L" : "M"}${((d / maxDays) * 100).toFixed(2)},${y(f(d)).toFixed(2)}`).join("");

  const onMove = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    setHover(Math.max(0, Math.min(maxDays, Math.round(((e.clientX - r.left) / r.width) * maxDays))));
  };
  const dot = (days: number, color: string) => (
    <span className="absolute h-[11px] w-[11px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0A0B0D]" style={{ left: `${(days / maxDays) * 100}%`, top: `${y(yours(days))}%`, background: color }} />
  );

  return (
    <figure>
      <figcaption className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px]">
        <span className="text-[#e6e9ee]">{pair} forward by date</span>
        {site && (
          <span className="flex gap-4 text-[#8A9099]">
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-4" style={{ background: LINE }} /> Your numbers
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-4 border-t-2 border-dashed" style={{ borderColor: SITE }} /> Site’s numbers
            </span>
          </span>
        )}
      </figcaption>
      <div className="flex">
        <div className="relative w-[58px] shrink-0 font-mono text-[10.5px] text-[#8A9099]" aria-hidden>
          {yTicks.map((t) => (
            <span key={t} className="absolute right-2 -translate-y-1/2" style={{ top: `${y(t)}%` }}>
              {yFmt(t)}
            </span>
          ))}
        </div>
        <div ref={box} className="relative h-[190px] flex-1 touch-pan-y" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" role="img" aria-label={`${pair} forward from ${fmtSpot(yours(0))} at spot to ${fmtSpot(yours(maxDays))} in 12 months. The table below lists the values.`}>
            {yTicks.map((t) => (
              <line key={t} x1="0" x2="100" y1={y(t)} y2={y(t)} stroke="#fff" strokeOpacity="0.07" vectorEffect="non-scaling-stroke" />
            ))}
            {site && <path d={path(site)} fill="none" stroke={SITE} strokeWidth="2" strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />}
            <path d={path(yours)} fill="none" stroke={LINE} strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            {hover !== null && <line x1={(hover / maxDays) * 100} x2={(hover / maxDays) * 100} y1="0" y2="100" stroke="#8A9099" strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />}
          </svg>
          {selectedDays !== null && dot(selectedDays, "#ffffff")}
          {/* The box stays inside the chart, in the half the line is not in, so it never covers the result above. */}
          {hover !== null && (
            <>
              {dot(hover, LINE)}
              <div className={`pointer-events-none absolute z-10 whitespace-nowrap rounded-md border border-white/10 bg-[#0A0B0D]/95 px-2.5 py-1.5 text-[11px] text-[#8A9099] ${y(yours(hover)) > 50 ? "top-0" : "bottom-0"}`} style={{ left: `${(hover / maxDays) * 100}%`, transform: `translateX(${-(hover / maxDays) * 100}%)` }}>
                {fmtDate(dateOf(hover))}
                <span className="block font-mono text-[#e6e9ee]">
                  {fmtSpot(yours(hover))} · {pointsText(hover)} pts
                </span>
                {site && <span className="block font-mono">site {fmtSpot(site(hover))}</span>}
              </div>
            </>
          )}
        </div>
      </div>
      <div className="relative ml-[58px] mt-2 h-4 text-[10.5px] text-[#8A9099]" aria-hidden>
        {ticks.map((t) => (
          <span key={t.label} className="absolute whitespace-nowrap" style={{ left: `${(t.days / maxDays) * 100}%`, transform: `translateX(${t.days === 0 ? "0" : t.days >= maxDays ? "-100%" : "-50%"})` }}>
            {t.label}
          </span>
        ))}
      </div>
    </figure>
  );
}
