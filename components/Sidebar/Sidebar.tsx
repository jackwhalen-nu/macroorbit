"use client";
/**
 * Slim left sidebar (SPEC.md §10): logo, lowercase wordmark, tagline, and the two freshness bars.
 * Includes the ⌘K search and the links between pages (Overlays / Countries / Sources arrive later).
 * On phones it collapses to a top bar, with search and the freshness bars behind a search button.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import Logo from "../Logo";
import { PAGES } from "../SiteHeader";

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

export interface SearchItem {
  key: string;
  label: string;
  sub: string;
  group: number;
  shape: number;
  place: string;
}

const isSearchKey = (e: KeyboardEvent) => (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k";

/**
 * ⌘K / Ctrl+K search: jump to any covered currency or country. On phones it opens focused, with
 * bigger rows; the 16px input text stops iPhones from zooming the page in when it is tapped.
 */
function Search({ items, onPick, phone = false }: { items: SearchItem[]; onPick: (it: SearchItem) => void; phone?: boolean }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isSearchKey(e)) {
        e.preventDefault();
        input.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    if (phone) input.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [phone]);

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
    <div className={phone ? "relative" : "relative mt-5"}>
      <input
        ref={input}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => !phone && setTimeout(() => setOpen(false), 120)}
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
        placeholder={phone ? "Search a currency or country" : "Search"}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="go"
        aria-label="Search currency or country"
        className={`w-full rounded-md border border-white/10 bg-white/[0.03] text-[#e6e9ee] placeholder:text-[#8A9099]/70 focus:border-white/25 focus:outline-none ${phone ? "px-3 py-2 text-[16px]" : "py-1.5 pl-2.5 pr-9 text-[12px]"}`}
      />
      {!phone && <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-white/10 px-1 font-sans text-[10px] text-[#8A9099]">⌘K</kbd>}
      {open && results.length > 0 && (
        <ul role="listbox" className={phone ? "mt-2" : "absolute left-0 right-0 top-full z-40 mt-1 overflow-hidden rounded-md border border-white/10 bg-[#0A0B0D]/95 py-1 backdrop-blur-md"}>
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
              className={`cursor-pointer rounded-md ${phone ? "px-3 py-2.5 text-[14px]" : "px-2.5 py-1.5 text-[12px]"} ${i === active ? "bg-white/10 text-white" : "text-[#c9ced6]"}`}
            >
              {it.label} <span className={`${phone ? "text-[12px]" : "text-[10.5px]"} text-[#8A9099]`}>{it.sub}</span>
            </li>
          ))}
        </ul>
      )}
      {open && query && results.length === 0 && (
        <div className={phone ? "px-3 pt-3 text-[13px]" : "absolute left-0 right-0 top-full z-40 mt-1 rounded-md border border-white/10 bg-[#0A0B0D]/95 px-2.5 py-2 text-[11px] text-[#8A9099]"}>No covered currency or country matches.</div>
      )}
    </div>
  );
}

export default function Sidebar({ generatedAt, summariesAt, summariesNote, asOfDate, searchItems, onPick, isPhone }: { generatedAt: string; summariesAt: string | null; summariesNote: string | null; asOfDate: string; searchItems: SearchItem[]; onPick: (it: SearchItem) => void; isPhone: boolean }) {
  const [searching, setSearching] = useState(false); // the phone search sheet

  useEffect(() => {
    if (!isPhone) return;
    const onKey = (e: KeyboardEvent) => {
      if (isSearchKey(e)) {
        e.preventDefault();
        setSearching(true);
      } else if (e.key === "Escape") setSearching(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isPhone]);

  const otherPages = PAGES.filter((p) => p.href !== "/");
  const freshness = (
    <>
      <Freshness label="Numbers updated" iso={generatedAt} />
      <Freshness label="Summaries updated" iso={summariesAt} note={summariesNote} />
      <div className="text-[10px] text-[#8A9099]/70">Data as of {asOfDate} (UTC)</div>
    </>
  );

  if (isPhone)
    return (
      <>
        {/* Phone top bar; the settings button sits to its right (SettingsPanel). */}
        <div className="absolute left-4 right-[62px] top-4 z-10 flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Logo size={16} />
              <span className="text-[14px] lowercase tracking-wide text-[#e6e9ee]">macroorbit</span>
            </div>
            <div className="pl-6 text-[11px] text-[#8A9099]">FX × rates, mapped</div>
          </div>
          <button type="button" onClick={() => setSearching(true)} aria-label="Search" className="rounded-md border border-white/10 bg-[#0A0B0D]/70 p-2 text-[#c9ced6] backdrop-blur-md">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
              <circle cx="7" cy="7" r="4.4" stroke="currentColor" strokeWidth="1.3" />
              <path d="m10.4 10.4 3.4 3.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <nav aria-label="Pages" className="absolute left-2 top-[62px] z-10 flex text-[13px]">
          <span aria-current="page" className="px-2 py-2 text-[#e6e9ee]">
            Globe
          </span>
          {otherPages.map((p) => (
            <Link key={p.href} href={p.href} className="px-2 py-2 text-[#9aa0a9]">
              {p.label}
            </Link>
          ))}
        </nav>
        {searching && (
          <div role="dialog" aria-label="Search" className="absolute inset-x-0 top-0 z-40 max-h-dvh overflow-y-auto rounded-b-xl border-b border-white/10 bg-[#0A0B0D]/95 p-4 backdrop-blur-md">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <Search
                  phone
                  items={searchItems}
                  onPick={(it) => {
                    setSearching(false);
                    onPick(it);
                  }}
                />
              </div>
              <button type="button" onClick={() => setSearching(false)} className="px-2 py-2.5 text-[13px] text-[#c9ced6]">
                Cancel
              </button>
            </div>
            <div className="mt-4 space-y-3 border-t border-white/[0.07] pt-4">{freshness}</div>
          </div>
        )}
      </>
    );

  return (
    <div className="pointer-events-none absolute bottom-0 left-0 top-0 z-10 flex w-56 flex-col justify-between p-5">
      <div className="pointer-events-auto">
        <div className="flex items-center gap-2">
          <Logo />
          <span className="text-[15px] lowercase tracking-wide text-[#e6e9ee]">macroorbit</span>
        </div>
        <div className="mt-1 pl-[26px] text-[11px] text-[#8A9099]">FX × rates, mapped</div>
        <Search items={searchItems} onPick={onPick} />
        <nav aria-label="Pages" className="mt-3 text-[12px]">
          <span aria-current="page" className="block rounded-md bg-white/[0.06] px-2.5 py-1.5 text-[#e6e9ee]">
            Globe
          </span>
          {otherPages.map((p) => (
            <Link key={p.href} href={p.href} className="mt-0.5 block rounded-md px-2.5 py-1.5 text-[#9aa0a9] hover:bg-white/[0.04] hover:text-[#e6e9ee]">
              {p.label}
            </Link>
          ))}
        </nav>
      </div>
      <div className="pointer-events-auto mb-28 space-y-3">{freshness}</div>
    </div>
  );
}
