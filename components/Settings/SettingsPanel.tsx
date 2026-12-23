"use client";
/** Right-hand settings panel (SPEC.md §10): changes apply to the globe instantly. */
import { MOVE_WINDOWS, type MoveWindow, OVERLAYS, type OverlayId } from "@/lib/overlays";
import { THEMES, THEME_IDS, type ThemeId } from "@/lib/themes";
import type { RegionId } from "../OverlayBar/LegendStrip";
import { REGIONS } from "../OverlayBar/LegendStrip";
import { Section, Segmented, Slider, Toggle } from "../ui";

export interface Settings {
  theme: ThemeId;
  overlay: OverlayId;
  moveWindow: MoveWindow;
  form: "globe" | "flat";
  labels: "off" | "codes" | "values";
  region: RegionId | null;
  hideUncovered: boolean;
  rotate: boolean;
  speed: number;
  arcs: boolean;
  borders: boolean;
  atmosphere: boolean;
  pointSize: number;
  density: number;
}

export default function SettingsPanel({
  open,
  onOpenChange,
  settings: s,
  set,
  isPhone,
  iconRight = 16,
}: {
  iconRight?: number;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  settings: Settings;
  set: <K extends keyof Settings>(k: K, v: Settings[K]) => void;
  isPhone: boolean;
}) {
  if (!open)
    return (
      <button
        type="button"
        onClick={() => onOpenChange(true)}
        aria-label="Open settings"
        className="absolute top-4 z-20 rounded-md border border-white/10 bg-[#0A0B0D]/70 p-2 text-[#c9ced6] backdrop-blur-md hover:border-white/25"
        style={{ right: iconRight }}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
          <path d="M2 4h7M12 4h2M2 12h2M7 12h7M9 2v4M4 10v4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      </button>
    );

  return (
    <aside
      aria-label="Settings"
      className={
        isPhone
          ? "absolute inset-x-0 bottom-0 z-30 max-h-[70dvh] overflow-y-auto rounded-t-xl border-t border-white/10 bg-[#0A0B0D]/90 backdrop-blur-md"
          : "absolute bottom-3 right-3 top-3 z-20 w-[284px] overflow-y-auto rounded-lg border border-white/10 bg-[#0A0B0D]/70 backdrop-blur-md"
      }
    >
      <div className="flex items-center justify-between px-4 pb-1 pt-3">
        <span className="text-[12px] text-[#c9ced6]">Settings</span>
        <button type="button" onClick={() => onOpenChange(false)} aria-label="Close settings" className="rounded px-1 text-[16px] leading-none text-[#8A9099] hover:text-white">
          ×
        </button>
      </div>

      <Section label="Data">
        <div role="radiogroup" aria-label="Overlay" className="space-y-0.5">
          {OVERLAYS.map((o) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={s.overlay === o.id}
              onClick={() => set("overlay", o.id)}
              title={o.definition}
              className={`block w-full rounded-md px-2 py-1.5 text-left text-[12px] transition-colors ${s.overlay === o.id ? "bg-white/10 text-white" : "text-[#9aa0a9] hover:bg-white/[0.04] hover:text-[#c9ced6]"}`}
            >
              {o.label}
              {s.overlay === o.id && <span className="mt-0.5 block text-[10.5px] leading-snug text-[#8A9099]">{o.definition}</span>}
            </button>
          ))}
        </div>
        {s.overlay === "currency_move" && <Segmented label="Move window" value={s.moveWindow} options={MOVE_WINDOWS} onChange={(v) => set("moveWindow", v)} />}
      </Section>

      <Section label="Appearance">
        <div className="grid grid-cols-4 gap-2">
          {THEME_IDS.map((id) => {
            const t = THEMES[id];
            return (
              <button
                key={id}
                type="button"
                onClick={() => set("theme", id)}
                aria-pressed={s.theme === id}
                aria-label={`${t.label} theme`}
                className={`rounded-md border p-1 text-[10px] transition-colors ${s.theme === id ? "border-white/40 text-white" : "border-white/[0.08] text-[#8A9099] hover:border-white/20"}`}
              >
                <span className="block h-2 rounded-sm" style={{ background: `linear-gradient(to right, ${t.seq.join(",")})` }} />
                <span className="mt-0.5 block h-2 rounded-sm" style={{ background: `linear-gradient(to right, ${t.div.join(",")})` }} />
                <span className="mt-1 block">{t.label}</span>
              </button>
            );
          })}
        </div>
      </Section>

      <Section label="Form">
        <Segmented label="Globe or flat map" value={s.form} options={[{ id: "globe", label: "Globe" }, { id: "flat", label: "Flat map" }]} onChange={(v) => set("form", v)} />
        <Segmented
          label="Labels"
          value={s.labels}
          options={[
            { id: "off", label: "No labels" },
            { id: "codes", label: "Codes" },
            { id: "values", label: "Values" },
          ]}
          onChange={(v) => set("labels", v)}
        />
      </Section>

      <Section label="Groups">
        <Segmented<"none" | RegionId>
          label="Highlight a region"
          value={s.region ?? "none"}
          options={[{ id: "none", label: "All" }, ...REGIONS.map((r) => ({ id: r.id, label: r.id === "LATAM" ? "LatAm" : r.label }))]}
          onChange={(v) => set("region", v === "none" ? null : v)}
        />
        <Toggle label="Hide uncovered countries" checked={s.hideUncovered} onChange={(v) => set("hideUncovered", v)} />
      </Section>

      <Section label="Motion">
        <Toggle label="Rotation" checked={s.rotate} onChange={(v) => set("rotate", v)} />
        <Slider label="Speed" value={s.speed} min={0} max={1} step={0.05} onChange={(v) => set("speed", v)} format={(v) => `${Math.round(v * 100)}%`} />
      </Section>

      <Section label="Drawn">
        <Toggle label="Carry arcs" checked={s.arcs} onChange={(v) => set("arcs", v)} />
        <Toggle label="Country borders" checked={s.borders} onChange={(v) => set("borders", v)} />
        <Toggle label="Atmosphere glow" checked={s.atmosphere} onChange={(v) => set("atmosphere", v)} />
        <Slider label="Point size" value={s.pointSize} min={1.5} max={6} step={0.1} onChange={(v) => set("pointSize", v)} format={(v) => v.toFixed(1)} />
        <Slider label="Point density" value={s.density} min={0.3} max={1} step={0.05} onChange={(v) => set("density", v)} format={(v) => `${Math.round(v * 100)}%`} />
      </Section>
    </aside>
  );
}
