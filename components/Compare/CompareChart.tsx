"use client";
/**
 * Both currencies against the dollar over the past year, as % change from the same first day
 * (dataviz: two lines on one axis, a zero line, a legend plus labels at the line ends, crosshair and
 * tooltip). Color belongs to the side: the first currency is blue, the second orange.
 */
import { scaleLinear } from "d3-scale";
import { useRef, useState } from "react";
import { type Performance, quarterTicks } from "@/lib/compare";
import { daysBetween } from "@/lib/dates";
import { fmtDate, fmtSigned } from "@/lib/format";

export const SERIES = ["#338ced", "#e76624"] as const; // dataviz dark slots 1 and 2, checked on this surface

const monthYear = (d: string) => fmtDate(d.slice(0, 7));

export default function CompareChart({ perf, codes }: { perf: Performance; codes: [string, string] }) {
  const [hover, setHover] = useState<number | null>(null); // days from the start
  const box = useRef<HTMLDivElement>(null);
  const total = daysBetween(perf.start, perf.end);
  const lines = perf.tracks.map((t) => {
    const pts = t.points.map(([d, v]) => [daysBetween(perf.start, d), v] as const);
    return { code: t.code, color: SERIES[codes.indexOf(t.code)], pts, last: pts.at(-1)![1], at: (day: number) => pts.filter(([d]) => d <= day).at(-1)! };
  });
  const all = lines.flatMap((l) => l.pts.map(([, v]) => v));
  const [lo, hi] = [Math.min(0, ...all), Math.max(0, ...all)];
  const pad = Math.max((hi - lo) * 0.08, 0.5);
  const y = scaleLinear([lo - pad, hi + pad], [100, 0]);
  const x = (day: number) => (day / total) * 100;
  const yTicks = y.ticks(5);
  const step = Math.abs((yTicks[1] ?? 1) - yTicks[0]);
  const tickText = (t: number) => fmtSigned(t, step < 1 ? 1 : 0, "%");

  // End labels, nudged apart when the lines finish close together (the plot is 230px high).
  const ends = lines.map((l) => ({ code: l.code, top: y(l.last) })).sort((p, q) => p.top - q.top);
  if (ends.length === 2 && ends[1].top - ends[0].top < 7) {
    const mid = (ends[0].top + ends[1].top) / 2;
    [ends[0].top, ends[1].top] = [mid - 3.5, mid + 3.5];
  }

  const onMove = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    setHover(Math.max(0, Math.min(total, Math.round(((e.clientX - r.left) / r.width) * total))));
  };
  const shown = hover === null ? null : lines.map((l) => ({ ...l, now: l.at(hover) }));
  const day = shown ? Math.max(...shown.map((s) => s.now[0])) : 0;
  const date = new Date(Date.parse(`${perf.start}T00:00:00Z`) + day * 86_400_000).toISOString().slice(0, 10);

  return (
    <figure>
      <figcaption className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <span className="text-[14px] text-[#e6e9ee]">
          The past year against the US dollar
          <span className="block text-[12px] text-[#8A9099]">
            Change since {fmtDate(perf.start)}, to {fmtDate(perf.end)}. Up means the currency rose.
          </span>
        </span>
        <span className="flex gap-5 text-[12.5px]">
          {lines.map((l) => (
            <span key={l.code} className="flex items-center gap-1.5">
              <span className="h-0.5 w-4" style={{ background: l.color }} />
              <span className="text-[#c9ced6]">{l.code}</span>
              <span className="font-mono text-[#e6e9ee]">{fmtSigned(l.last, 1, "%")}</span>
            </span>
          ))}
        </span>
      </figcaption>
      <div className="flex">
        <div className="relative w-[46px] shrink-0 font-mono text-[10.5px] text-[#8A9099]" aria-hidden>
          {yTicks.map((t) => (
            <span key={t} className="absolute right-2 -translate-y-1/2" style={{ top: `${y(t)}%` }}>
              {tickText(t)}
            </span>
          ))}
        </div>
        <div ref={box} className="relative h-[230px] flex-1 touch-pan-y" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" role="img" aria-label={`Change against the US dollar from ${fmtDate(perf.start)} to ${fmtDate(perf.end)}: ${lines.map((l) => `${l.code} ${fmtSigned(l.last, 1, "%")}`).join(", ")}.`}>
            {yTicks.map((t) => (
              <line key={t} x1="0" x2="100" y1={y(t)} y2={y(t)} stroke="#fff" strokeOpacity={t === 0 ? 0.28 : 0.07} vectorEffect="non-scaling-stroke" />
            ))}
            {lines.map((l) => (
              <path key={l.code} d={l.pts.map(([d, v], i) => `${i ? "L" : "M"}${x(d).toFixed(2)},${y(v).toFixed(2)}`).join("")} fill="none" stroke={l.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            ))}
            {hover !== null && <line x1={x(day)} x2={x(day)} y1="0" y2="100" stroke="#8A9099" strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />}
          </svg>
          {shown && (
            <>
              {shown.map((s) => (
                <span key={s.code} className="absolute h-[11px] w-[11px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0f1013]" style={{ left: `${x(s.now[0])}%`, top: `${y(s.now[1])}%`, background: s.color }} />
              ))}
              {/* The box sits beside the guide line, so it never covers the dots, in the half with more room. */}
              <div
                className={`pointer-events-none absolute z-10 whitespace-nowrap rounded-md border border-white/10 bg-[#0A0B0D]/95 px-2.5 py-1.5 text-[11px] text-[#8A9099] ${shown.reduce((sum, s) => sum + y(s.now[1]), 0) / shown.length > 50 ? "top-0" : "bottom-0"}`}
                style={{ left: `${x(day)}%`, transform: `translateX(${x(day) > 50 ? "calc(-100% - 8px)" : "8px"})` }}
              >
                {fmtDate(date)}
                {shown.map((s) => (
                  <span key={s.code} className="flex items-center gap-1.5">
                    <span className="h-0.5 w-3" style={{ background: s.color }} />
                    {s.code} <span className="ml-auto pl-2 font-mono text-[#e6e9ee]">{fmtSigned(s.now[1], 1, "%")}</span>
                  </span>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="relative w-[38px] shrink-0 text-[11.5px] text-[#c9ced6]" aria-hidden>
          {ends.map((e) => (
            <span key={e.code} className="absolute left-2 -translate-y-1/2" style={{ top: `${e.top}%` }}>
              {e.code}
            </span>
          ))}
        </div>
      </div>
      <div className="relative ml-[46px] mr-[38px] mt-2 h-4 text-[10.5px] text-[#8A9099]" aria-hidden>
        {quarterTicks(perf.start, perf.end).map((d, i, a) => {
          const at = x(daysBetween(perf.start, d));
          return (
            <span key={d} className={`absolute whitespace-nowrap ${i % 2 ? "hidden sm:inline" : ""}`} style={{ left: `${at}%`, transform: `translateX(${i === 0 ? "0" : i === a.length - 1 && at > 95 ? "-100%" : "-50%"})` }}>
              {monthYear(d)}
            </span>
          );
        })}
      </div>
    </figure>
  );
}
