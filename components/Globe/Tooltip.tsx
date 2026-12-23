"use client";
/** Hover tooltip: the raw value (never just a color), its as-of date, and any stale/missing note. */
import type { GCurrency } from "@/lib/globe-data";
import { TOOLTIP_W, tooltipPlacement } from "@/lib/tooltip";
import { DIRECTION_LABEL, type MoveWindow, type OverlayDef, type OverlayValue, arrow, formatValue } from "@/lib/overlays";

const fmtDate = (s: string | null | undefined) => {
  if (!s) return "—";
  if (/^\d{4}$/.test(s)) return s;
  const d = new Date(`${s.length === 7 ? `${s}-01` : s}T00:00:00Z`);
  return s.length === 7
    ? d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })
    : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
};

export default function Tooltip(p: {
  x: number;
  y: number;
  countryName: string;
  currency: GCurrency | null;
  def: OverlayDef;
  value: OverlayValue | null;
  color: string | null;
  beyondScale: boolean;
  moveWindow: MoveWindow;
}) {
  const { left, top, above } = tooltipPlacement(p.x, p.y, window.innerWidth, window.innerHeight);
  const c = p.currency;
  const v = p.value;
  const isEuroMember = c?.code === "EUR";

  return (
    <div role="tooltip" className="pointer-events-none absolute z-30 rounded-md border border-white/10 bg-[#0A0B0D]/85 p-3 text-[12px] shadow-xl backdrop-blur-md" style={{ left, top, width: TOOLTIP_W, transform: above ? "translateY(-100%)" : undefined }}>
      <div className="text-[13px] text-white">
        {p.countryName}
        {isEuroMember && <span className="text-[#8A9099]"> · Euro area</span>}
      </div>
      {!c || !v ? (
        <div className="mt-1 text-[#8A9099]">Not covered</div>
      ) : (
        <>
          <div className="mt-0.5 text-[#8A9099]">
            <span className="font-mono">{c.code}</span> · {c.name}
            {c.pair && <span className="font-mono"> · {c.pair}</span>}
            {c.ndf && <span className="ml-1 rounded-sm border border-white/15 px-1 text-[10px] uppercase tracking-wide">NDF</span>}
          </div>
          <div className="mt-2 border-t border-white/[0.07] pt-2">
            <div className="text-[10px] uppercase tracking-[0.12em] text-[#8A9099]/80">
              {p.def.label}
              {p.def.id === "currency_move" && ` · ${p.moveWindow.toUpperCase()}`}
            </div>
            {p.def.kind === "categorical" && v.direction ? (
              <div className="mt-1 flex items-center gap-2">
                {p.color && <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />}
                <span className="text-[15px] text-white">{DIRECTION_LABEL[v.direction]}</span>
                <span className="text-[#8A9099]">
                  {c.policy.lastChange
                    ? `last change ${c.policy.lastChange.bp > 0 ? "+" : "\u2212"}${Math.abs(c.policy.lastChange.bp)} bp on ${fmtDate(c.policy.lastChange.date)}${v.monthsSinceChange != null ? ` (${v.monthsSinceChange} mo ago)` : ""}`
                    : c.policy.noChangeSince
                      ? `no change since ${fmtDate(c.policy.noChangeSince)}`
                      : ""}
                </span>
              </div>
            ) : v.v !== null ? (
              <div className="mt-1 flex items-baseline gap-2">
                {p.color && <span className="h-2.5 w-2.5 translate-y-[1px] rounded-full" style={{ background: p.color }} />}
                <span className="font-mono text-[15px] text-white">
                  {p.def.signed && <span className="mr-1 text-[11px]">{arrow(v.v)}</span>}
                  {formatValue(v.v, p.def, p.def.id === "policy_rate" ? 3 : 2)}
                </span>
                {p.beyondScale && <span className="text-[10px] text-[#8A9099]">beyond scale</span>}
              </div>
            ) : (
              <div className="mt-1 text-[#c9ced6]">
                {v.na ? "n/a" : "No data"}
                <span className="block text-[11px] text-[#8A9099]">{v.missing}</span>
              </div>
            )}
            {p.def.id === "policy_rate" && v.v !== null && <div className="mt-0.5 text-[11px] text-[#8A9099]">{c.policy.rateName}{c.policy.effectiveFrom ? ` · effective ${fmtDate(c.policy.effectiveFrom)}` : ""}</div>}
            {(v.v !== null || v.direction) && (
              <div className="mt-1 text-[11px] text-[#8A9099]">
                as of {fmtDate(v.asOf)}
                {v.source && <span className="block truncate">{v.source}</span>}
              </div>
            )}
            {v.stale && (
              <div className="mt-2 rounded-sm border border-amber-400/30 bg-amber-400/[0.08] px-2 py-1 text-[11px] text-amber-200">
                <span className="font-medium uppercase tracking-wide">Stale</span> · {v.stale}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
