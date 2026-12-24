"use client";
/**
 * The time slider (SPEC.md §11, Phase 7): drag to a trading day in the past year, or press play to
 * step through it a week at a time. The last stop is the live snapshot. Overlays without a saved
 * history stay on their latest numbers, and the bar says so instead of offering a slider.
 */
import { fmtDate } from "@/lib/format";
import { type OverlayId, overlayDef } from "@/lib/overlays";
import { PAST_OVERLAYS, hasPast, yearTicks } from "@/lib/past";

export default function TimeSlider(p: {
  dates: string[];
  index: number;
  onIndex: (i: number) => void;
  playing: boolean;
  onPlay: (playing: boolean) => void;
  overlay: OverlayId;
  onOverlay: (id: OverlayId) => void;
  onClose: () => void;
}) {
  const last = p.dates.length - 1;
  const live = p.index >= last;
  const label = live ? "Latest" : fmtDate(p.dates[p.index]);
  const close = (
    <button type="button" onClick={p.onClose} aria-label="Close the time slider and go back to the latest numbers" className="-mr-1 shrink-0 rounded px-1.5 text-[18px] leading-none text-[#8A9099] hover:text-white">
      ×
    </button>
  );
  const box = "pointer-events-auto basis-full rounded-md border border-white/[0.08] bg-[#0A0B0D]/70 px-3 py-2 backdrop-blur-sm";

  if (!hasPast(p.overlay))
    return (
      <section aria-label="Time slider" className={`${box} flex items-start gap-3`}>
        <div className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-2 text-[11px] text-[#c9ced6]">
          <span>{overlayDef(p.overlay).label} only has its latest numbers here. These go back a year:</span>
          <span className="flex flex-wrap gap-1.5">
            {PAST_OVERLAYS.map((id) => (
              <button key={id} type="button" onClick={() => p.onOverlay(id)} className="rounded border border-white/15 px-2 py-1 text-[11px] text-[#e6e9ee] hover:border-white/35">
                {overlayDef(id).label}
              </button>
            ))}
          </span>
        </div>
        {close}
      </section>
    );

  return (
    <section aria-label="Time slider" className={`${box} flex items-center gap-3`}>
      <button
        type="button"
        onClick={() => p.onPlay(!p.playing)}
        aria-label={p.playing ? "Pause" : "Play the past year"}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/20 text-white hover:border-white/45 hover:bg-white/10"
      >
        <svg viewBox="0 0 12 12" className="h-3 w-3" fill="currentColor" aria-hidden>
          {p.playing ? <path d="M2 1h3v10H2zM7 1h3v10H7z" /> : <path d="M3 1l8 5-8 5z" />}
        </svg>
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <span className="whitespace-nowrap font-mono text-[13px] text-white">{label}</span>
          <span className="hidden truncate text-[10px] text-[#8A9099] sm:block">Colors mean the same on every date</span>
        </div>
        <input
          type="range"
          min={0}
          max={last}
          step={1}
          value={p.index}
          onChange={(e) => p.onIndex(Number(e.target.value))}
          aria-label="Date"
          aria-valuetext={live ? `Latest, ${fmtDate(p.dates[last])}` : label}
          className="block !h-6 w-full cursor-pointer accent-white/80"
        />
        {/* The thumb's center stops 8px short of each end, so the labels do too. */}
        <div className="relative mx-2 h-3.5 font-mono text-[10px] text-[#8A9099]" aria-hidden>
          <span className="absolute -left-2">{fmtDate(p.dates[0].slice(0, 7))}</span>
          {yearTicks(p.dates).map((t) => (
            <span key={t.date} className="absolute -translate-x-1/2" style={{ left: `${t.at * 100}%` }}>
              {t.label}
            </span>
          ))}
          <span className="absolute -right-2">Latest</span>
        </div>
      </div>
      {close}
    </section>
  );
}
