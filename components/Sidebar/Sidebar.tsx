"use client";
/**
 * Slim left sidebar (SPEC.md §10): logo, lowercase wordmark, tagline, and the two freshness bars.
 * Search (⌘K) and the Overlays / Countries / Sources / About pages arrive with Phases 3–5.
 * On phones it collapses to a top bar.
 */
import { useState } from "react";

const DAY = 86_400_000;

function Freshness({ label, iso, emptyNote }: { label: string; iso: string | null; emptyNote: string }) {
  const [now] = useState(() => Date.now()); // read the clock once, not on every render
  const ageDays = iso ? (now - Date.parse(iso)) / DAY : null;
  // Full when fresh, empties over a week (summaries get an amber "may be out of date" after 7 days).
  const fill = ageDays === null ? 0 : Math.max(0.06, Math.min(1, 1 - ageDays / 7));
  const date = iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : null;
  return (
    <div>
      <div className="flex justify-between text-[10.5px]">
        <span>{label}</span>
        <span className="font-mono text-[#c9ced6]">{date ?? "—"}</span>
      </div>
      <div className="mt-1 h-[3px] rounded-full bg-white/[0.06]">
        <div className="h-full rounded-full bg-[#8A9099]" style={{ width: `${fill * 100}%` }} />
      </div>
      {!iso && <div className="mt-1 text-[10px] text-[#8A9099]/70">{emptyNote}</div>}
    </div>
  );
}

export function Logo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="6.2" stroke="#c9ced6" strokeWidth="1.4" />
      <ellipse cx="12" cy="12" rx="10.6" ry="4.2" transform="rotate(-24 12 12)" stroke="#8A9099" strokeWidth="1" />
      <circle cx="21" cy="8" r="1.4" fill="#c9ced6" />
    </svg>
  );
}

export default function Sidebar({ generatedAt, asOfDate }: { generatedAt: string; asOfDate: string }) {
  return (
    <>
      {/* Desktop */}
      <nav aria-label="MacroOrbit" className="pointer-events-none absolute bottom-0 left-0 top-0 z-10 hidden w-56 flex-col justify-between p-5 md:flex">
        <div className="pointer-events-auto">
          <div className="flex items-center gap-2">
            <Logo />
            <span className="text-[15px] lowercase tracking-wide text-[#e6e9ee]">macroorbit</span>
          </div>
          <div className="mt-1 pl-[26px] text-[11px] text-[#8A9099]">FX × rates, mapped</div>
        </div>
        <div className="pointer-events-auto mb-28 space-y-3">
          <Freshness label="Numbers updated" iso={generatedAt} emptyNote="" />
          <Freshness label="Summaries updated" iso={null} emptyNote="AI summaries arrive in Phase 4" />
          <div className="text-[10px] text-[#8A9099]/70">Data as of {asOfDate} (UTC)</div>
        </div>
      </nav>
      {/* Phone top bar */}
      <div className="absolute inset-x-0 top-0 z-10 flex items-center gap-2 px-4 py-3 md:hidden">
        <Logo size={16} />
        <span className="text-[14px] lowercase tracking-wide text-[#e6e9ee]">macroorbit</span>
        <span className="text-[11px] text-[#8A9099]">FX × rates, mapped</span>
      </div>
    </>
  );
}
