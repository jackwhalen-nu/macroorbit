"use client";
/**
 * Slim left sidebar (SPEC.md §10): logo, lowercase wordmark, tagline, and the two freshness bars.
 * Includes the ⌘K search. The Overlays / Countries / Sources / About pages arrive later.
 * On phones it collapses to a top bar.
 */
import { useEffect, useRef, useState } from "react";

const DAY = 86_400_000;

function Freshness({ label, iso, note }: { label: string; iso: string | null; note?: string | null }) {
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
      {note && <div className="mt-1 text-[10px] text-[#8A9099]">{note}</div>}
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

export interface SearchItem {
  key: string;
  label: string;
  sub: string;
  group: number;
  shape: number;
  place: string;
}

/** ⌘K / Ctrl+K search: jump to any covered currency or country. */
function Search({ items, onPick }: { items: SearchItem[]; onPick: (it: SearchItem) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const query = q.trim().toLowerCase();
  const results = query
    ? items.filter((it) => it.label.toLowerCase().includes(query) || it.sub.toLowerCase().includes(query)).sort((a, b) => Number(!a.label.toLowerCase().startsWith(query)) - Number(!b.label.toLowerCase().startsWith(query))).slice(0, 8)
    : [];
  const pick = (it: SearchItem) => {
    onPick(it);
    setQ("");
    setOpen(false);
    input.current?.blur();
  };

  return (
    <div className="relative mt-5">
      <input
        ref={input}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, results.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && results[active]) pick(results[active]);
          else if (e.key === "Escape") {
            setQ("");
            input.current?.blur();
          }
        }}
        placeholder="Search"
        aria-label="Search currency or country"
        className="w-full rounded-md border border-white/10 bg-white/[0.03] py-1.5 pl-2.5 pr-9 text-[12px] text-[#e6e9ee] placeholder:text-[#8A9099]/70 focus:border-white/25 focus:outline-none"
      />
      <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-white/10 px-1 font-sans text-[10px] text-[#8A9099]">⌘K</kbd>
      {open && results.length > 0 && (
        <ul role="listbox" className="absolute left-0 right-0 top-full z-40 mt-1 overflow-hidden rounded-md border border-white/10 bg-[#0A0B0D]/95 py-1 backdrop-blur-md">
          {results.map((it, i) => (
            <li
              key={it.key}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(it);
              }}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer px-2.5 py-1.5 text-[12px] ${i === active ? "bg-white/10 text-white" : "text-[#c9ced6]"}`}
            >
              {it.label} <span className="text-[10.5px] text-[#8A9099]">{it.sub}</span>
            </li>
          ))}
        </ul>
      )}
      {open && query && results.length === 0 && (
        <div className="absolute left-0 right-0 top-full z-40 mt-1 rounded-md border border-white/10 bg-[#0A0B0D]/95 px-2.5 py-2 text-[11px] text-[#8A9099]">No covered currency or country matches.</div>
      )}
    </div>
  );
}

export default function Sidebar({ generatedAt, summariesAt, summariesNote, asOfDate, searchItems, onPick }: { generatedAt: string; summariesAt: string | null; summariesNote: string | null; asOfDate: string; searchItems: SearchItem[]; onPick: (it: SearchItem) => void }) {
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
          <Search items={searchItems} onPick={onPick} />
        </div>
        <div className="pointer-events-auto mb-28 space-y-3">
          <Freshness label="Numbers updated" iso={generatedAt} />
          <Freshness label="Summaries updated" iso={summariesAt} note={summariesNote} />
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
