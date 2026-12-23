"use client";
/**
 * 1-year spot sparkline with a hover crosshair and tooltip (dataviz: thin 2px line, recessive axes,
 * hover layer by default, value text in text ink — never the series color).
 */
import { useMemo, useRef, useState } from "react";
import { fmtDate, fmtSpot } from "@/lib/format";

const W = 252;
const H = 72;
const PAD = { t: 6, r: 4, b: 6, l: 4 };
const LINE = "#338ced"; // dataviz dark-mode categorical slot 1

export default function Sparkline({ data, pair }: { data: [string, number][]; pair: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);

  const geom = useMemo(() => {
    if (data.length < 2) return null;
    const vals = data.map((d) => d[1]);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const span = hi - lo || hi * 0.01 || 1;
    const x = (i: number) => PAD.l + (i / (data.length - 1)) * (W - PAD.l - PAD.r);
    const y = (v: number) => PAD.t + (1 - (v - lo) / span) * (H - PAD.t - PAD.b);
    const path = data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d[1]).toFixed(1)}`).join("");
    const area = `${path}L${x(data.length - 1).toFixed(1)},${H - PAD.b}L${x(0).toFixed(1)},${H - PAD.b}Z`;
    return { x, y, path, area, lo, hi, iLo: vals.indexOf(lo), iHi: vals.indexOf(hi) };
  }, [data]);

  if (!geom) return <div className="text-[11px] text-[#8A9099]">Not enough history for a sparkline.</div>;

  const [base, quote] = pair.split("/");
  const ccy = base === "USD" ? quote : base;
  const risingMeans = base === "USD" ? `${ccy} weaker` : `${ccy} stronger`;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = ref.current!.getBoundingClientRect();
    const t = (e.clientX - r.left) / r.width;
    setHover(Math.max(0, Math.min(data.length - 1, Math.round(t * (data.length - 1)))));
  };

  const h = hover !== null ? data[hover] : null;
  return (
    <div>
      <div className="relative">
        <svg
          ref={ref}
          viewBox={`0 0 ${W} ${H}`}
          className="block h-[72px] w-full touch-none"
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
          role="img"
          aria-label={`${pair} over the last year: low ${fmtSpot(geom.lo)}, high ${fmtSpot(geom.hi)}, latest ${fmtSpot(data[data.length - 1][1])}`}
        >
          <defs>
            <linearGradient id="spark-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={LINE} stopOpacity="0.22" />
              <stop offset="100%" stopColor={LINE} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={geom.area} fill="url(#spark-fill)" />
          <path d={geom.path} fill="none" stroke={LINE} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          {/* low / high markers */}
          <circle cx={geom.x(geom.iLo)} cy={geom.y(geom.lo)} r="2.5" fill="#0A0B0D" stroke="#8A9099" strokeWidth="1" />
          <circle cx={geom.x(geom.iHi)} cy={geom.y(geom.hi)} r="2.5" fill="#0A0B0D" stroke="#8A9099" strokeWidth="1" />
          {hover !== null && (
            <>
              <line x1={geom.x(hover)} x2={geom.x(hover)} y1={PAD.t} y2={H - PAD.b} stroke="#8A9099" strokeWidth="1" strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
              <circle cx={geom.x(hover)} cy={geom.y(data[hover][1])} r="4" fill={LINE} stroke="#0A0B0D" strokeWidth="2" />
            </>
          )}
        </svg>
        {h && (
          <div
            className="pointer-events-none absolute -top-7 rounded border border-white/10 bg-[#0A0B0D]/90 px-1.5 py-0.5 font-mono text-[10px] text-[#e6e9ee]"
            style={{ left: `${(hover! / (data.length - 1)) * 100}%`, transform: `translateX(${hover! / (data.length - 1) > 0.7 ? "-100%" : hover! / (data.length - 1) < 0.3 ? "0" : "-50%"})` }}
          >
            {fmtSpot(h[1])} · {fmtDate(h[0])}
          </div>
        )}
      </div>
      <div className="mt-1 flex justify-between font-mono text-[10px] text-[#8A9099]">
        <span>{fmtDate(data[0][0])}</span>
        <span>
          low {fmtSpot(geom.lo)} · high {fmtSpot(geom.hi)}
        </span>
      </div>
      <div className="mt-0.5 text-[10px] text-[#8A9099]/80">
        {pair}, 1 year · rising line = {risingMeans}
      </div>
    </div>
  );
}
