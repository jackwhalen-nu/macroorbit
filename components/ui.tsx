"use client";
/** Small, quiet UI primitives shared by the panels (SPEC.md §10: small gray text, thin dividers). */
import type { ReactNode } from "react";

export function SectionLabel({ children }: { children: ReactNode }) {
  return <div className="mb-2 text-[10px] font-medium uppercase tracking-[0.14em] text-[#8A9099]/80">{children}</div>;
}

export function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="border-t border-white/[0.07] px-4 py-3 first:border-t-0">
      <SectionLabel>{label}</SectionLabel>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 text-[12px] text-[#c9ced6]">
      <span>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative h-[18px] w-[32px] shrink-0 rounded-full border transition-colors ${checked ? "border-white/30 bg-white/25" : "border-white/10 bg-white/[0.04]"}`}
      >
        <span className={`absolute top-[2px] h-3 w-3 rounded-full bg-white transition-all ${checked ? "left-[16px] opacity-100" : "left-[2px] opacity-50"}`} />
      </button>
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-md border border-white/10 bg-white/[0.03] p-[2px]">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={`flex-1 rounded-[5px] px-2 py-1 text-[11px] transition-colors ${value === o.id ? "bg-white/15 text-white" : "text-[#8A9099] hover:text-[#c9ced6]"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Slider({ label, value, min, max, step, onChange, format }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  return (
    <label className="block text-[12px] text-[#c9ced6]">
      <span className="flex justify-between">
        <span>{label}</span>
        <span className="font-mono text-[11px] text-[#8A9099]">{format ? format(value) : value}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1 w-full accent-white/80"
        aria-label={label}
      />
    </label>
  );
}
