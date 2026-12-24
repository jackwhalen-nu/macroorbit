"use client";
/**
 * Bottom legend strip (SPEC.md §10): "BY REGION" chips (count + the region's range on the current
 * overlay; click to highlight) and, at the right end, the overlay's color scale, units and as-of.
 */
import type { ReactNode } from "react";
import type { GCurrency } from "@/lib/globe-data";
import { DIRECTION_LABEL, type Direction, type MoveWindow, type OverlayDef, type OverlayValue, formatValue } from "@/lib/overlays";
import type { OverlayScale } from "@/lib/scales";
import { NEUTRAL } from "@/lib/themes";

export type RegionId = "G10" | "LATAM" | "EMEA" | "ASIA";
/** Region identity dots use the first four validated categorical slots (dark mode). */
export const REGIONS: { id: RegionId; label: string; dot: string }[] = [
  { id: "G10", label: "G10", dot: "#338ced" },
  { id: "LATAM", label: "Latin America", dot: "#e76624" },
  { id: "EMEA", label: "EMEA", dot: "#00a888" },
  { id: "ASIA", label: "Asia", dot: "#d28e05" },
];

const fmtAsOf = (s: string | null) => {
  if (!s) return "";
  if (/^\d{4}$/.test(s)) return s;
  const d = new Date(`${s.length === 7 ? `${s}-01` : s}T00:00:00Z`);
  return d.toLocaleDateString("en-US", s.length === 7 ? { month: "short", year: "numeric", timeZone: "UTC" } : { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
};

export default function LegendStrip(p: {
  def: OverlayDef;
  scale: OverlayScale;
  currencies: GCurrency[];
  values: OverlayValue[];
  colorHex: string[];
  moveWindow: MoveWindow;
  asOf: string | null;
  region: RegionId | null;
  onRegion: (r: RegionId | null) => void;
  /** Space to leave on the right for an open side panel (px, desktop). */
  rightInset: number;
  /** The time slider, when it's on: a full-width row above the chips. */
  timeSlider: ReactNode;
  onTimeSlider: () => void;
}) {
  const digits = p.def.id === "policy_rate" ? 2 : 1;
  const regionSummary = (r: RegionId) => {
    const idx = p.currencies.map((c, i) => (c.region === r ? i : -1)).filter((i) => i >= 0);
    if (p.def.kind === "categorical") {
      const counts: Record<Direction, number> = { hike: 0, hold: 0, cut: 0 };
      for (const i of idx) if (p.values[i].direction) counts[p.values[i].direction!]++;
      return { n: idx.length, range: (["hike", "hold", "cut"] as const).filter((d) => counts[d]).map((d) => `${counts[d]} ${d}`).join(" · ") || "—" };
    }
    const nums = idx.map((i) => p.values[i].v).filter((v): v is number => v !== null);
    if (!nums.length) return { n: idx.length, range: "no data" };
    const lo = Math.min(...nums);
    const hi = Math.max(...nums);
    return { n: idx.length, range: lo === hi ? formatValue(lo, p.def, digits) : `${formatValue(lo, p.def, digits)} to ${formatValue(hi, p.def, digits)}` };
  };

  return (
    <div className="pointer-events-none absolute bottom-0 left-0 right-0 z-10 flex flex-wrap items-end gap-x-6 gap-y-3 px-4 pb-4 md:left-56 md:right-[var(--legend-right)]" style={{ "--legend-right": `${p.rightInset}px` } as React.CSSProperties}>
      {p.timeSlider}

      {/* Region chips */}
      <div className="pointer-events-auto">
        <div className="mb-1.5 flex items-center gap-3">
          <span className="text-[10px] uppercase tracking-[0.14em] text-[#8A9099]/80">By region</span>
          <button
            type="button"
            aria-pressed={!!p.timeSlider}
            onClick={p.onTimeSlider}
            className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors ${p.timeSlider ? "border-white/30 bg-white/10 text-white" : "border-white/15 bg-[#0A0B0D]/60 text-[#c9ced6] hover:border-white/35"}`}
          >
            <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden>
              <circle cx="6" cy="6" r="5" />
              <path d="M6 3.2V6l2 1.3" />
            </svg>
            Past year
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {REGIONS.map((r) => {
            const s = regionSummary(r.id);
            const active = p.region === r.id;
            return (
              <button
                key={r.id}
                type="button"
                aria-pressed={active}
                onClick={() => p.onRegion(active ? null : r.id)}
                className={`rounded-md border px-2.5 py-1.5 text-left transition-colors ${active ? "border-white/30 bg-white/10" : "border-white/[0.08] bg-[#0A0B0D]/60 hover:border-white/20"} backdrop-blur-sm`}
              >
                <div className="flex items-center gap-1.5 text-[11px] text-[#c9ced6]">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: r.dot }} />
                  {r.label}
                  <span className="font-mono text-[10px] text-[#8A9099]">{s.n}</span>
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-[#8A9099]">{s.range}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Scale */}
      <div className="pointer-events-auto ml-auto min-w-[260px] rounded-md border border-white/[0.08] bg-[#0A0B0D]/60 px-3 py-2 backdrop-blur-sm">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[11px] text-[#c9ced6]">
            {p.def.label}
            {p.def.id === "currency_move" && ` · ${p.moveWindow.toUpperCase()}`}
          </span>
          <span className="text-[10px] text-[#8A9099]">
            {p.def.unit && <span className="mr-2">{p.def.unit === "%" ? "%" : p.def.unit}</span>}
            {p.asOf && `as of ${fmtAsOf(p.asOf)}`}
          </span>
        </div>
        {p.def.kind === "categorical" ? (
          <div className="mt-1.5 flex gap-3">
            {(["hike", "hold", "cut"] as const).map((d) => (
              <span key={d} className="flex items-center gap-1.5 text-[11px] text-[#c9ced6]">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.scale.categoryColor(d) }} />
                {DIRECTION_LABEL[d]}
              </span>
            ))}
          </div>
        ) : (
          <>
            <div className="mt-1.5 h-2 rounded-full" style={{ background: `linear-gradient(to right, ${p.scale.stops.map((s) => `${s.color} ${(s.t * 100).toFixed(1)}%`).join(", ")})` }} />
            <div className="mt-1 flex justify-between font-mono text-[10px] text-[#8A9099]">
              {p.scale.ticks.map((t) => (
                <span key={t.t}>{t.label}</span>
              ))}
            </div>
            {p.def.kind === "diverging" && (
              <div className="mt-0.5 flex justify-between text-[10px] text-[#8A9099]/80">
                <span>▼ {p.def.ends?.[0]}</span>
                <span>{p.def.ends?.[1]} ▲</span>
              </div>
            )}
          </>
        )}
        <div className="mt-1.5 flex gap-3 border-t border-white/[0.06] pt-1.5 text-[10px] text-[#8A9099]">
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full border" style={{ borderColor: NEUTRAL.noData }} />
            No data
          </span>
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: NEUTRAL.uncovered }} />
            Not covered
          </span>
          {p.scale.beyond.length > 0 && <span className="ml-auto">capped: {p.scale.beyond.map((b) => b.code).join(", ")}</span>}
        </div>
      </div>
    </div>
  );
}
