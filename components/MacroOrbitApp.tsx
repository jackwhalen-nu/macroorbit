"use client";
/**
 * MacroOrbit's main screen: particle globe + sidebar + settings panel + legend strip + tooltip.
 * All state lives here; the scene only receives colors and settings.
 */
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { GlobeData } from "@/lib/globe-data";
import { type MoveWindow, type OverlayId, hasValue, overlayDef, overlayValue } from "@/lib/overlays";
import { currenciesOn, hasPast, pastDates, weekLater, yearOfValues } from "@/lib/past";
import { buildScale, hexToRgb01 } from "@/lib/scales";
import { NEUTRAL, THEMES, type ThemeId } from "@/lib/themes";
import GlobeScene, { type ArcSpec, type HoverInfo, type LabelSpec } from "./Globe/GlobeScene";
import { type GlobeGeometry, loadGlobeGeometry } from "./Globe/geometry";
import Tooltip from "./Globe/Tooltip";
import LegendStrip, { REGIONS, type RegionId } from "./OverlayBar/LegendStrip";
import SettingsPanel, { type Settings } from "./Settings/SettingsPanel";
import Sidebar, { type SearchItem } from "./Sidebar/Sidebar";
import TimeSlider from "./TimeSlider/TimeSlider";
import CountryPanel, { PHONE_PANEL_HEIGHT } from "./CountryPanel/CountryPanel";
import { formatValue } from "@/lib/overlays";
import { buildPanel, type CpiRelease } from "@/lib/panel";
import { EURO_AREA, mainShapes, pageTitle, placeSlug } from "@/lib/places";
import type { SummariesFile } from "@/lib/schema";
import { isSummaryOutdated } from "@/lib/summaries";

function useMedia(query: string) {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
const PHONE = "(max-width: 767px)";

function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** Where the globe turns when a region chip is clicked (longitude facing the viewer). */
const REGION_FOCUS_LON: Record<RegionId, number> = { G10: -25, LATAM: -65, EMEA: 22, ASIA: 112 };

type Selection = { group: number; shape: number; place?: string };
const PANEL_W = 316;
const SETTINGS_W = 284;
/** Time slider: pause between the weekly steps while playing (about 18 seconds for the year). */
const PLAY_STEP_MS = 340;

export default function MacroOrbitApp({ data, cpiCalendar = {}, summaries }: { data: GlobeData; cpiCalendar?: Record<string, CpiRelease>; summaries: SummariesFile }) {
  const [now] = useState(() => Date.now()); // for the "may be out of date" label: when the page is viewed, not built
  const reducedMotion = useMedia("(prefers-reduced-motion: reduce)");
  const isPhone = useMedia(PHONE);
  // This component only runs in the browser (loaded with ssr: false), so these checks can run once at startup.
  const [startedOnPhone] = useState(() => window.matchMedia(PHONE).matches);
  const [webglOk] = useState(webglAvailable);
  const [geo, setGeo] = useState<GlobeGeometry | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const error = webglOk ? loadError : "Your browser can't draw 3D graphics (WebGL is off or unsupported), so the globe can't be shown here.";
  const [hover, setHover] = useState<HoverInfo | null>(null);
  // Phones: lighter globe and a closed settings sheet by default (SPEC.md §10).
  // The country in the web address (/brazil) opens first.
  const pathname = usePathname();
  const [askedSlug] = useState(pathname.slice(1));
  const [settingsOpen, setSettingsOpen] = useState(!startedOnPhone && !askedSlug);
  const [settings, setSettings] = useState<Settings>(() => ({
    theme: "default",
    overlay: "policy_rate",
    moveWindow: "1d",
    form: "globe",
    labels: "codes",
    region: null,
    hideUncovered: false,
    rotate: true,
    speed: 0.35,
    arcs: true,
    borders: false,
    atmosphere: true,
    pointSize: startedOnPhone ? 2.6 : 3.2,
    density: startedOnPhone ? 0.55 : 1,
  }));
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setSettings((s) => ({ ...s, [k]: v }));
  const labelEls = useRef(new Map<string, HTMLDivElement>());
  const [picked, setSelected] = useState<Selection | null | undefined>(undefined); // undefined = nothing clicked yet
  const select = (sel: Selection | null) => {
    setSelected(sel);
    if (sel) setSettingsOpen(false); // the country panel opens in place of the settings panel
  };

  // Esc closes the country panel.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !(e.target instanceof HTMLInputElement)) setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!webglOk) return;
    loadGlobeGeometry()
      .then(setGeo)
      .catch(() => setLoadError("The globe's map data didn't load. Please refresh the page."));
  }, [webglOk]);

  const currencies = data.currencies;
  const def = overlayDef(settings.overlay);

  // Time slider: `shown` is every currency as it stood on the chosen day. The last stop is the live
  // snapshot, and so is everything on an overlay without a saved history.
  const dates = useMemo(() => pastDates(data), [data]);
  const lastDay = dates.length - 1;
  const [timeOn, setTimeOn] = useState(false);
  const [day, setDay] = useState(lastDay);
  const [playing, setPlaying] = useState(false);
  const timeMoves = timeOn && hasPast(settings.overlay);
  const pastDate = timeMoves && day < lastDay ? dates[day] : null;
  const shown = useMemo(() => (pastDate ? currenciesOn(data, pastDate) : data.currencies), [data, pastDate]);
  useEffect(() => {
    if (!playing || !timeMoves) return;
    const t = setTimeout(() => {
      const next = weekLater(dates, day);
      setDay(next);
      if (next >= lastDay) setPlaying(false);
    }, PLAY_STEP_MS);
    return () => clearTimeout(t);
  }, [playing, timeMoves, dates, day, lastDay]);
  const toggleTime = () => {
    setTimeOn(!timeOn);
    setPlaying(false);
    setDay(lastDay);
  };
  const play = (on: boolean) => {
    if (on && day >= lastDay) setDay(0); // from the end, play starts over
    setPlaying(on);
  };
  const theme = THEMES[settings.theme];

  // Overlay values and the color scale.
  const values = useMemo(() => shown.map((c) => overlayValue(c, settings.overlay, settings.moveWindow)), [shown, settings.overlay, settings.moveWindow]);
  // With the slider on, the color scale fits the whole year, so a color means the same on every date.
  const yearValues = useMemo(() => (timeMoves ? yearOfValues(data, settings.overlay, settings.moveWindow) : undefined), [timeMoves, data, settings.overlay, settings.moveWindow]);
  const scale = useMemo(() => {
    const nums = values.map((v, i) => ({ code: currencies[i].code, v: v.v })).filter((x): x is { code: string; v: number } => x.v !== null);
    return buildScale(def, nums, settings.theme, yearValues);
  }, [values, currencies, def, settings.theme, yearValues]);

  const { groupColor, groupStyle, colorHex } = useMemo(() => {
    const colorHex = values.map((v) => (!hasValue(v) ? NEUTRAL.noData : def.kind === "categorical" ? scale.categoryColor(v.direction!) : scale.color(v.v!)));
    return { colorHex, groupColor: colorHex.map(hexToRgb01), groupStyle: values.map((v) => (hasValue(v) ? 1 : 2)) };
  }, [values, scale, def.kind]);

  // Country shapes ↔ currencies.
  const { groupOfShape, anchors } = useMemo(() => {
    const g = new Int16Array(geo?.countries.length ?? 0).fill(-1);
    const anchors = new Map<string, [number, number]>();
    if (!geo) return { groupOfShape: g, anchors };
    const byIso = new Map<string, number>();
    currencies.forEach((c, i) => c.countries.forEach((iso) => byIso.set(iso, i)));
    let best = new Map<number, number>();
    geo.countries.forEach((m, si) => {
      if (!m.iso3) return;
      const gi = byIso.get(m.iso3);
      if (gi === undefined) return;
      g[si] = gi;
      if (!best.has(gi) || m.dots > geo.countries[best.get(gi)!].dots) best.set(gi, si);
    });
    // The euro area's label and arc anchor sit on Germany.
    const deu = geo.countries.findIndex((m) => m.iso3 === "DEU");
    const eur = currencies.findIndex((c) => c.code === "EUR");
    if (deu >= 0 && eur >= 0) best = new Map(best).set(eur, deu);
    for (const [gi, si] of best) anchors.set(currencies[gi].code, geo.countries[si].anchor);
    return { groupOfShape: g, anchors };
  }, [geo, currencies]);

  const shapeOf = useMemo(() => mainShapes(geo?.countries ?? []), [geo]);

  // Search (⌘K): every covered currency and country. A currency jumps to its main country (the
  // euro to the euro area, anchored on Germany); a country opens its currency's panel.
  const searchItems: SearchItem[] = useMemo(() => {
    if (!geo) return [];
    const primaryShape = (iso: string) => shapeOf.get(iso) ?? -1;
    const items: SearchItem[] = [];
    currencies.forEach((c, gi) => {
      const iso = c.code === "EUR" ? "DEU" : c.countries[0];
      const shape = primaryShape(iso);
      if (shape >= 0) items.push({ key: c.code, label: c.code, sub: c.name, group: gi, shape, place: c.code === "EUR" ? EURO_AREA : geo.countries[shape].name });
      if (c.countries.length > 1)
        for (const iso3 of c.countries) {
          const sh = primaryShape(iso3);
          if (sh >= 0) items.push({ key: `${c.code}-${iso3}`, label: geo.countries[sh].name, sub: `${c.code} · ${c.name}`, group: gi, shape: sh, place: geo.countries[sh].name });
        }
      else if (shape >= 0) items.push({ key: `${c.code}-${iso}`, label: geo.countries[shape].name, sub: `${c.code} · ${c.name}`, group: gi, shape, place: geo.countries[shape].name });
    });
    return items;
  }, [geo, shapeOf, currencies]);

  // Until something is clicked, the open country is the one in the web address.
  const asked = useMemo<Selection | null>(() => searchItems.find((it) => placeSlug(it.place) === askedSlug) ?? null, [searchItems, askedSlug]);
  const selected = picked === undefined ? asked : picked;
  // A click on a small island (its own shape on the map) still counts as its country.
  const place = selected && geo ? (selected.place ?? geo.countries[shapeOf.get(geo.countries[selected.shape].iso3 ?? "") ?? selected.shape].name) : null;
  const path = place ? `/${placeSlug(place)}` : "/";

  // Keep the web address and the tab title in step with the open country, so the address can be
  // shared as it is. It replaces the entry rather than adding one: Back leaves the globe in one step.
  useEffect(() => {
    if (!geo) return;
    if (window.location.pathname !== path) window.history.replaceState(null, "", path);
    document.title = pageTitle(place);
  }, [geo, path, place]);

  const flyTo = useMemo(() => {
    if (!selected || !geo) return null;
    const [lat, lon] = geo.countries[selected.shape].anchor;
    return { lat, lon };
  }, [selected, geo]);

  const panelModel = useMemo(() => {
    if (!selected || !place) return null;
    const c = currencies[selected.group];
    return buildPanel(c, { place, today: data.asOfDate, cpiRelease: cpiCalendar[c.code] ?? null, summary: summaries.items.find((s) => s.code === c.code) ?? null, nowMs: now });
  }, [selected, place, currencies, data.asOfDate, cpiCalendar, summaries, now]);

  const outdatedCount = summaries.items.filter((s) => isSummaryOutdated(s.as_of, now)).length;
  const summariesNote = outdatedCount
    ? `${outdatedCount} of ${summaries.items.length} may be out of date`
    : summaries.items.length < currencies.length
      ? `Written for ${summaries.items.length} of ${currencies.length} currencies so far`
      : null;

  const rightPanelW = isPhone ? 0 : selected ? PANEL_W : settingsOpen ? SETTINGS_W : 0;

  const regionOfGroup = useMemo(() => currencies.map((c) => REGIONS.findIndex((r) => r.id === c.region) + 1), [currencies]);

  // Carry arcs: US → the five highest-carry currencies, brighter for bigger differentials.
  const arcs: ArcSpec[] = useMemo(() => {
    const us = anchors.get("USD");
    if (!us) return [];
    const top = shown
      .map((c) => ({ code: c.code, v: c.carry.v }))
      .filter((x): x is { code: string; v: number } => x.v !== null && x.v > 0 && x.code !== "USD")
      .sort((a, b) => b.v - a.v)
      .slice(0, 5);
    const max = top[0]?.v ?? 1;
    return top.filter((t) => anchors.has(t.code)).map((t) => ({ from: us, to: anchors.get(t.code)!, strength: Math.min(1, t.v / max) }));
  }, [shown, anchors]);

  const labels: LabelSpec[] = useMemo(() => [...anchors].map(([key, [lat, lon]]) => ({ key, lat, lon })), [anchors]);

  const latestAsOf = useMemo(() => values.map((v) => v.asOf).filter((x): x is string => !!x).sort().at(-1) ?? null, [values]);

  const sceneSettings = {
    form: settings.form,
    rotate: settings.rotate,
    speed: settings.speed,
    pointSize: settings.pointSize,
    density: settings.density,
    borders: settings.borders,
    atmosphere: settings.atmosphere,
    arcs: settings.arcs,
    region: settings.region ? REGIONS.findIndex((r) => r.id === settings.region) + 1 : 0,
    hideUncovered: settings.hideUncovered,
    reducedMotion,
  };

  const hovered = hover && geo ? { info: hover, shape: geo.countries[hover.shape], currency: hover.group >= 0 ? shown[hover.group] : null } : null;

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#0A0B0D] font-sans text-[#8A9099]">
      {/* Globe */}
      <div className="absolute inset-0" onPointerLeave={() => setHover(null)}>
        {geo && !error && (
          <GlobeScene
            geo={geo}
            groupOfShape={groupOfShape}
            regionOfGroup={regionOfGroup}
            groupColor={groupColor}
            groupStyle={groupStyle}
            uncoveredColor={hexToRgb01(NEUTRAL.uncovered)}
            oceanColor={hexToRgb01(NEUTRAL.ocean)}
            accentColor={hexToRgb01(theme.div[6])}
            atmosphereColor={hexToRgb01(theme.seq[3])}
            borderColor={hexToRgb01("#8A9099")}
            settings={sceneSettings}
            arcs={arcs}
            labels={labels}
            labelEls={labelEls}
            onHover={setHover}
            viewShiftPx={rightPanelW ? Math.round(rightPanelW / 2) : 0}
            coveredBottom={isPhone && selected ? PHONE_PANEL_HEIGHT : 0}
            liftPx={timeOn ? (isPhone ? 90 : 40) : 0}
            focusLon={settings.region ? REGION_FOCUS_LON[settings.region] : null}
            selectedGroup={selected?.group ?? -1}
            flyTo={flyTo}
            onSelect={(sel) => select(sel)}
          />
        )}
        {/* Labels (positioned every frame by the scene) */}
        {settings.labels !== "off" && (
          <div className="pointer-events-none absolute inset-0" aria-hidden>
            {labels.map((l) => {
              const i = currencies.findIndex((c) => c.code === l.key);
              const v = values[i];
              const text =
                settings.labels === "codes"
                  ? l.key
                  : !hasValue(v)
                    ? `${l.key} —`
                    : def.kind === "categorical"
                      ? `${l.key} ${v.direction}`
                      : `${l.key} ${formatValue(v.v!, def, def.unit === "%" && !def.signed ? 2 : 1)}`;
              return (
                <div
                  key={l.key}
                  ref={(el) => {
                    if (el) labelEls.current.set(l.key, el);
                    else labelEls.current.delete(l.key);
                  }}
                  className="absolute left-0 top-0 whitespace-nowrap rounded-sm px-1 font-mono text-[10px] text-white/85 [text-shadow:0_0_4px_#0A0B0D,0_0_2px_#0A0B0D]"
                  style={{ opacity: 0 }}
                >
                  <span className={(settings.region && currencies[i].region !== settings.region) || (selected && selected.group !== i) ? "opacity-30" : undefined}>{text}</span>
                </div>
              );
            })}
          </div>
        )}
        {!geo && !error && (
          <div className="absolute inset-0 flex items-center justify-center text-[12px] tracking-wide text-[#8A9099]">Loading the globe…</div>
        )}
        {error && (
          <div className="absolute inset-0 flex items-center justify-center p-8">
            <p className="max-w-sm text-center text-[13px] leading-relaxed text-[#c9ced6]">{error}</p>
          </div>
        )}
      </div>

      <Sidebar generatedAt={data.generatedAt} summariesAt={summaries.generated_at_utc} summariesNote={summariesNote} asOfDate={data.asOfDate} searchItems={searchItems} onPick={(it) => select({ group: it.group, shape: it.shape, place: it.place })} isPhone={isPhone} />

      <SettingsPanel
        open={settingsOpen && !selected}
        onOpenChange={(v) => {
          if (v) setSelected(null);
          setSettingsOpen(v);
        }}
        settings={settings}
        set={set}
        isPhone={isPhone}
        iconRight={selected && !isPhone ? PANEL_W + 24 : 16}
      />

      {panelModel && <CountryPanel model={panelModel} path={path} onClose={() => setSelected(null)} isPhone={isPhone} globeDate={pastDate} />}

      <LegendStrip
        def={def}
        scale={scale}
        currencies={currencies}
        values={values}
        colorHex={colorHex}
        moveWindow={settings.moveWindow}
        asOf={latestAsOf}
        region={settings.region}
        onRegion={(r: RegionId | null) => set("region", r)}
        rightInset={rightPanelW ? rightPanelW + 16 : 56}
        onTimeSlider={toggleTime}
        timeSlider={
          timeOn && (
            <TimeSlider
              dates={dates}
              index={day}
              onIndex={(i) => {
                setPlaying(false);
                setDay(i);
              }}
              playing={playing && timeMoves}
              onPlay={play}
              overlay={settings.overlay}
              onOverlay={(id) => set("overlay", id)}
              onClose={toggleTime}
            />
          )
        }
      />

      {/* On phones the open country panel already says it all, so the info box stays out of the way. */}
      {hovered && !(isPhone && selected) && (
        <Tooltip
          x={hovered.info.x}
          y={hovered.info.y}
          countryName={hovered.shape.name}
          currency={hovered.currency}
          def={def}
          value={hovered.info.group >= 0 ? values[hovered.info.group] : null}
          color={hovered.info.group >= 0 ? colorHex[hovered.info.group] : null}
          beyondScale={hovered.currency ? scale.beyond.some((b) => b.code === hovered.currency!.code) : false}
          moveWindow={settings.moveWindow as MoveWindow}
        />
      )}
    </div>
  );
}

export type { OverlayId, ThemeId };
