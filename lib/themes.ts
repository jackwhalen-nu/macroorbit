/**
 * Color theme presets (SPEC.md §10, Appearance). Each theme has:
 *  - seq: a single-hue sequential ramp, dark → light (dark-mode anchor: low values are the darker
 *         step, still ≥ 2.5:1 against the canvas so nothing disappears)
 *  - div: a diverging ramp [negative pole … neutral gray … positive pole]
 *
 * Generated in OKLCH and checked with the dataviz skill's validator against the #0A0B0D canvas:
 * every sequential ramp passes the ordinal checks (monotone lightness, single hue, low-end contrast);
 * every diverging pair passes CVD separation (protan/deutan ΔE ≥ 8), the normal-vision floor
 * (ΔE ≥ 15) and 3:1 contrast. Mono is lightness-only by design.
 */
export const THEMES = {
  default: { label: "Default", seq: ["#1557a1", "#2a6fc0", "#3f87df", "#54a0fe", "#85baff", "#b3d4fe", "#d9eaff"], div: ["#ef6661", "#cc6c65", "#a96e69", "#747474", "#6182ae", "#568ed5", "#4699fe"] },
  lava: { label: "Lava", seq: ["#982f14", "#b64529", "#d55a3c", "#f57050", "#fe987e", "#ffc0af", "#ffe0d8"], div: ["#ea6f2f", "#c97249", "#a7725a", "#747474", "#8377a9", "#927ccf", "#a17ff5"] },
  ocean: { label: "Ocean", seq: ["#046470", "#027d8c", "#0c97a9", "#09b2c7", "#56cadd", "#8de0ef", "#baf4fe"], div: ["#d6812e", "#b97d49", "#9d785a", "#747474", "#4f8c8f", "#239ea4", "#0dadb4"] },
  forest: { label: "Forest", seq: ["#036a2f", "#1f8441", "#369d56", "#4cb86a", "#7ace8d", "#a3e3b0", "#c8f6d0"], div: ["#c374d5", "#ab74b8", "#94729b", "#747474", "#618d69", "#53a066", "#3bb360"] },
  aurora: { label: "Aurora", seq: ["#594899", "#6f5eb7", "#8675d5", "#9e8cf4", "#b6aafe", "#d0c9ff", "#e7e4fe"], div: ["#a780e6", "#967cc4", "#8677a3", "#747474", "#588d76", "#3ea17c", "#07b382"] },
  mono: { label: "Mono", seq: ["#585858", "#6f6f6f", "#868686", "#9e9e9e", "#b7b7b7", "#d1d1d1", "#e8e8e8"], div: ["#3d3d3d", "#4d4d4d", "#606060", "#747474", "#9e9e9e", "#c4c4c4", "#e8e8e8"] },
  sunset: { label: "Sunset", seq: ["#7b4c00", "#986106", "#b87507", "#d98b09", "#e9a959", "#fac68b", "#ffe3c4"], div: ["#878af8", "#7f83d1", "#777cab", "#747474", "#9a7a4e", "#b5812e", "#ca8907"] },
} as const;

export type ThemeId = keyof typeof THEMES;
export const THEME_IDS = Object.keys(THEMES) as ThemeId[];

/** Fixed colors that don't follow the theme. */
export const NEUTRAL = {
  canvas: "#0A0B0D",
  chrome: "#8A9099",
  /** Countries MacroOrbit doesn't cover: dim gray dots. */
  uncovered: "#3a3f47",
  /** Covered, but no value for this overlay: drawn as hollow rings so it isn't confused with "0". */
  noData: "#6b7079",
  ocean: "#1c2330",
} as const;
