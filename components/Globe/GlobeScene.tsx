"use client";
/* eslint-disable react-hooks/immutability --
 * three.js is imperative: this file deliberately mutates GPU buffer attributes and shader uniforms
 * (created once with useMemo) from effects and the per-frame loop, which is react-three-fiber's
 * documented pattern. Nothing here mutates React state or props. */
/**
 * The three.js scene: particle globe, atmosphere, borders, carry arcs, hover picking and labels.
 * Rendering is driven by uniforms so overlay, theme and form changes never rebuild geometry.
 */
import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { OCEAN, nearestDot, type GlobeGeometry } from "./geometry";
import {
  FLAT_K,
  atmosphereFragment,
  atmosphereVertex,
  dotFragment,
  dotVertex,
  lineFragment,
  lineVertex,
  streamFragment,
  streamVertex,
} from "./shaders";

const DEG = Math.PI / 180;
const CAMERA_Z = 3.9;
const PHONE_TOP_BAR = 100; // px: the logo and page links at the top of a phone screen

export interface ArcSpec {
  from: [number, number]; // lat, lon (deg)
  to: [number, number];
  strength: number; // 0..1
}

export interface LabelSpec {
  key: string;
  lat: number;
  lon: number;
}

export interface HoverInfo {
  dot: number;
  shape: number;
  group: number;
  x: number;
  y: number;
}

export interface SceneSettings {
  form: "globe" | "flat";
  rotate: boolean;
  speed: number; // 0..1
  pointSize: number; // px-ish
  density: number; // 0.3..1
  borders: boolean;
  atmosphere: boolean;
  arcs: boolean;
  region: number; // 0 none, 1..4
  hideUncovered: boolean;
  reducedMotion: boolean;
}

export interface GlobeSceneProps {
  geo: GlobeGeometry;
  /** Shape index → currency index (or -1). */
  groupOfShape: Int16Array;
  /** Currency index → region index 1..4. */
  regionOfGroup: number[];
  /** Per-currency color (rgb 0..1) and style (1 value, 2 no-data). */
  groupColor: [number, number, number][];
  groupStyle: number[];
  uncoveredColor: [number, number, number];
  oceanColor: [number, number, number];
  accentColor: [number, number, number];
  atmosphereColor: [number, number, number];
  borderColor: [number, number, number];
  settings: SceneSettings;
  arcs: ArcSpec[];
  labels: LabelSpec[];
  labelEls: React.RefObject<Map<string, HTMLDivElement>>;
  onHover: (h: HoverInfo | null) => void;
  /** Shift the globe's centre left by this many CSS px (to clear an open side panel). */
  viewShiftPx: number;
  /** Share of the screen height a panel covers from the bottom (phones); the globe moves up to clear it. */
  coveredBottom: number;
  /** Moves the globe up a little to make room for the time slider (px). */
  liftPx: number;
  /** Longitude (deg) to turn toward, e.g. when a region is highlighted; null = no focus. */
  focusLon: number | null;
  /** Opened country: its currency index, and where to fly the camera. */
  selectedGroup: number;
  flyTo: { lat: number; lon: number } | null;
  onSelect: (sel: { group: number; shape: number } | null) => void;
}

export default function GlobeScene(props: GlobeSceneProps) {
  return (
    <Canvas
      camera={{ position: [0, 0, CAMERA_Z], fov: 40, near: 0.1, far: 50 }}
      dpr={[1, 2]}
      // preserveDrawingBuffer only in development, so screenshots of the dev server capture the globe.
      gl={{ antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: process.env.NODE_ENV === "development" }}
      onPointerMissed={(e) => {
        props.onHover(null);
        if (e.type === "click") props.onSelect(null);
      }}
      style={{ position: "absolute", inset: 0 }}
    >
      <color attach="background" args={["#0A0B0D"]} />
      <Scene {...props} />
    </Canvas>
  );
}

/** JS twin of the shader's placeAt(), for labels and picking. */
function placeAt(latDeg: number, lonDeg: number, spin: number, morph: number, out: THREE.Vector3) {
  const lat = latDeg * DEG;
  const lon = lonDeg * DEG;
  const s = new THREE.Vector3(Math.cos(lat) * Math.sin(lon + spin), Math.sin(lat), Math.cos(lat) * Math.cos(lon + spin));
  const f = new THREE.Vector3(lon * FLAT_K, lat * FLAT_K, 0);
  return out.copy(s).lerp(f, morph);
}

function Scene(p: GlobeSceneProps) {
  const { camera, size, gl } = useThree();
  const controls = useRef<OrbitControlsImpl | null>(null);
  const s = p.settings;

  // ---------------- dots ----------------
  const { geometry: dotGeo, colorAttr, prevAttr, styleAttr, groupAttr, regionAttr } = useMemo(() => {
    const g = p.geo;
    const n = g.count;
    const ll = new Float32Array(n * 2);
    const rand = new Float32Array(n);
    const country = new Float32Array(n);
    const kind = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      ll[2 * i] = g.latDeg[i] * DEG;
      ll[2 * i + 1] = g.lonDeg[i] * DEG;
      // deterministic pseudo-random seed per dot
      const x = Math.sin(i * 12.9898 + g.lonDeg[i] * 78.233) * 43758.5453;
      rand[i] = x - Math.floor(x);
      country[i] = g.country[i] === OCEAN ? -1 : g.country[i];
      kind[i] = g.kind[i];
    }
    const geometry = new THREE.BufferGeometry();
    // three needs a position attribute for bounds; real placement happens in the shader.
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geometry.setAttribute("aLatLon", new THREE.BufferAttribute(ll, 2));
    geometry.setAttribute("aRand", new THREE.BufferAttribute(rand, 1));
    geometry.setAttribute("aCountry", new THREE.BufferAttribute(country, 1));
    geometry.setAttribute("aKind", new THREE.BufferAttribute(kind, 1));
    const colorAttr = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    const prevAttr = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    const styleAttr = new THREE.BufferAttribute(new Float32Array(n), 1);
    const groupAttr = new THREE.BufferAttribute(new Float32Array(n), 1);
    const regionAttr = new THREE.BufferAttribute(new Float32Array(n), 1);
    geometry.setAttribute("aColor", colorAttr);
    geometry.setAttribute("aColorPrev", prevAttr);
    geometry.setAttribute("aStyle", styleAttr);
    geometry.setAttribute("aGroup", groupAttr);
    geometry.setAttribute("aRegion", regionAttr);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 6);
    return { geometry, colorAttr, prevAttr, styleAttr, groupAttr, regionAttr };
  }, [p.geo]);

  const dotMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: dotVertex,
        fragmentShader: dotFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uMorph: { value: 0 },
          uSpin: { value: -1.3 },
          uAssemble: { value: 0 },
          uPointSize: { value: 3 },
          uPixelRatio: { value: 1 },
          uDensity: { value: 1 },
          uColorMix: { value: 1 },
          uHoverGroup: { value: -1 },
          uHoverCountry: { value: -1 },
          uRegion: { value: 0 },
          uHideUncovered: { value: 0 },
          uShimmer: { value: 1 },
          uGridStep: { value: 1 },
          uSelectedGroup: { value: -1 },
        },
      }),
    [],
  );

  // Group / region membership per dot.
  useEffect(() => {
    const g = p.geo;
    for (let i = 0; i < g.count; i++) {
      const c = g.country[i];
      const grp = c === OCEAN ? -2 : p.groupOfShape[c];
      groupAttr.array[i] = grp;
      regionAttr.array[i] = grp >= 0 ? p.regionOfGroup[grp] : 0;
    }
    groupAttr.needsUpdate = true;
    regionAttr.needsUpdate = true;
  }, [p.geo, p.groupOfShape, p.regionOfGroup, groupAttr, regionAttr]);

  // Colors: start a cross-fade from what's on screen to the new overlay/theme colors.
  const colorMix = useRef(1);
  useEffect(() => {
    const g = p.geo;
    const prev = prevAttr.array as Float32Array;
    const cur = colorAttr.array as Float32Array;
    const m = colorMix.current;
    for (let i = 0; i < cur.length; i++) prev[i] = prev[i] + (cur[i] - prev[i]) * m;
    for (let i = 0; i < g.count; i++) {
      const c = g.country[i];
      const grp = c === OCEAN ? -2 : p.groupOfShape[c];
      const rgb = grp >= 0 ? p.groupColor[grp] : grp === -2 ? p.oceanColor : p.uncoveredColor;
      cur[3 * i] = rgb[0];
      cur[3 * i + 1] = rgb[1];
      cur[3 * i + 2] = rgb[2];
      styleAttr.array[i] = grp >= 0 ? p.groupStyle[grp] : grp === -2 ? 3 : 0;
    }
    colorAttr.needsUpdate = true;
    prevAttr.needsUpdate = true;
    styleAttr.needsUpdate = true;
    colorMix.current = p.settings.reducedMotion ? 1 : 0;
  }, [p.geo, p.groupOfShape, p.groupColor, p.groupStyle, p.uncoveredColor, p.oceanColor, p.settings.reducedMotion, colorAttr, prevAttr, styleAttr]);

  // ---------------- borders ----------------
  const borderGeo = useMemo(() => {
    const b = p.geo.borders;
    const n = b.length / 2;
    const ll = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      ll[2 * i] = b[2 * i] * DEG;
      ll[2 * i + 1] = b[2 * i + 1] * DEG;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geometry.setAttribute("aLatLon", new THREE.BufferAttribute(ll, 2));
    geometry.setAttribute("aLift", new THREE.BufferAttribute(new Float32Array(n).fill(0.002), 1));
    geometry.setAttribute("aT", new THREE.BufferAttribute(new Float32Array(n), 1));
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 6);
    return geometry;
  }, [p.geo]);
  const borderMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: lineVertex,
        fragmentShader: lineFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uMorph: { value: 0 }, uSpin: { value: 0 }, uColor: { value: new THREE.Color() }, uOpacity: { value: 0.2 }, uTime: { value: 0 }, uDash: { value: 0 } },
      }),
    [],
  );

  // ---------------- carry arcs ----------------
  const { arcGeo, streamGeo } = useMemo(() => {
    const SEG = 72;
    const ll: number[] = [];
    const lift: number[] = [];
    const tt: number[] = [];
    const sFrom: number[] = [];
    const sTo: number[] = [];
    const sPhase: number[] = [];
    const sHeight: number[] = [];
    const sSpeed: number[] = [];
    const toVec = (la: number, lo: number) => new THREE.Vector3(Math.cos(la * DEG) * Math.sin(lo * DEG), Math.sin(la * DEG), Math.cos(la * DEG) * Math.cos(lo * DEG));
    for (const a of p.arcs) {
      const A = toVec(...a.from);
      const B = toVec(...a.to);
      const om = Math.acos(THREE.MathUtils.clamp(A.dot(B), -1, 1));
      const h = 0.12 + 0.22 * (om / Math.PI);
      const pts: [number, number, number, number][] = [];
      for (let k = 0; k <= SEG; k++) {
        const t = k / SEG;
        const P = A.clone().multiplyScalar(Math.sin((1 - t) * om)).add(B.clone().multiplyScalar(Math.sin(t * om))).divideScalar(Math.max(Math.sin(om), 1e-4));
        pts.push([Math.asin(THREE.MathUtils.clamp(P.y, -1, 1)), Math.atan2(P.x, P.z), h * Math.sin(Math.PI * t), t]);
      }
      for (let k = 1; k < pts.length; k++)
        for (const q of [pts[k - 1], pts[k]]) {
          ll.push(q[0], q[1]);
          lift.push(q[2]);
          tt.push(q[3]);
        }
      const dots = 3 + Math.round(a.strength * 7);
      for (let d = 0; d < dots; d++) {
        sFrom.push(a.from[0] * DEG, a.from[1] * DEG);
        sTo.push(a.to[0] * DEG, a.to[1] * DEG);
        sPhase.push(d / dots);
        sHeight.push(h);
        sSpeed.push(0.08 + 0.06 * a.strength);
      }
    }
    const arcGeo = new THREE.BufferGeometry();
    arcGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array((ll.length / 2) * 3), 3));
    arcGeo.setAttribute("aLatLon", new THREE.BufferAttribute(new Float32Array(ll), 2));
    arcGeo.setAttribute("aLift", new THREE.BufferAttribute(new Float32Array(lift), 1));
    arcGeo.setAttribute("aT", new THREE.BufferAttribute(new Float32Array(tt), 1));
    arcGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 6);
    const streamGeo = new THREE.BufferGeometry();
    streamGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array((sPhase.length || 1) * 3), 3));
    streamGeo.setAttribute("aFrom", new THREE.BufferAttribute(new Float32Array(sFrom), 2));
    streamGeo.setAttribute("aTo", new THREE.BufferAttribute(new Float32Array(sTo), 2));
    streamGeo.setAttribute("aPhase", new THREE.BufferAttribute(new Float32Array(sPhase), 1));
    streamGeo.setAttribute("aHeight", new THREE.BufferAttribute(new Float32Array(sHeight), 1));
    streamGeo.setAttribute("aSpeed", new THREE.BufferAttribute(new Float32Array(sSpeed), 1));
    streamGeo.setDrawRange(0, sPhase.length);
    streamGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 6);
    return { arcGeo, streamGeo };
  }, [p.arcs]);
  // Free the old arcs when new ones replace them (the time slider can do this many times).
  useEffect(
    () => () => {
      arcGeo.dispose();
      streamGeo.dispose();
    },
    [arcGeo, streamGeo],
  );
  const arcMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: lineVertex,
        fragmentShader: lineFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uMorph: { value: 0 }, uSpin: { value: 0 }, uColor: { value: new THREE.Color() }, uOpacity: { value: 0.55 }, uTime: { value: 0 }, uDash: { value: 1 } },
      }),
    [],
  );
  const streamMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: streamVertex,
        fragmentShader: streamFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uMorph: { value: 0 }, uSpin: { value: 0 }, uColor: { value: new THREE.Color() }, uTime: { value: 0 }, uPixelRatio: { value: 1 } },
      }),
    [],
  );

  // ---------------- atmosphere ----------------
  const atmoMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: atmosphereVertex,
        fragmentShader: atmosphereFragment,
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uColor: { value: new THREE.Color() }, uOpacity: { value: 1 } },
      }),
    [],
  );

  // Theme-dependent colors.
  useEffect(() => {
    borderMat.uniforms.uColor.value.setRGB(...p.borderColor);
    arcMat.uniforms.uColor.value.setRGB(...p.accentColor);
    streamMat.uniforms.uColor.value.setRGB(...p.accentColor);
    atmoMat.uniforms.uColor.value.setRGB(...p.atmosphereColor);
  }, [p.borderColor, p.accentColor, p.atmosphereColor, borderMat, arcMat, streamMat, atmoMat]);

  // ---------------- motion & interaction state ----------------
  const state = useRef({ start: -1, now: 0, morph: s.form === "flat" ? 1 : 0, spin: -1.3, lastInteract: -Infinity, hovering: false, dragging: false, focusSpin: null as number | null });

  // Turn the globe so a focused longitude faces the camera (front = lon + spin = 0), the short way round.
  useEffect(() => {
    if (p.focusLon === null) return;
    const st = state.current;
    let target = -p.focusLon * DEG;
    while (target - st.spin > Math.PI) target -= 2 * Math.PI;
    while (target - st.spin < -Math.PI) target += 2 * Math.PI;
    st.focusSpin = target;
    st.lastInteract = st.now;
  }, [p.focusLon]);

  // Camera distance per form: the globe at CAMERA_Z; the flat map backs off until the whole map
  // fits the width left of an open panel. Switching form glides the camera there.
  const camPos = useRef(new THREE.Vector3(0, 0, CAMERA_Z));
  const camLook = useRef(new THREE.Vector3());
  const camGliding = useRef(false);
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const mapW = 2 * Math.PI * FLAT_K * 1.06; // + a little margin
    const availFrac = Math.max(0.4, (size.width - p.viewShiftPx * 2) / size.width);
    const fitZ = mapW / (availFrac * cam.aspect) / (2 * Math.tan((cam.fov * DEG) / 2));
    // Globe: keep the whole sphere (plus halo) inside the narrower side, e.g. a phone in portrait.
    const availAspect = (size.width - p.viewShiftPx * 2) / size.height;
    const globeZ = Math.max(CAMERA_Z, 1.3 / (Math.tan((cam.fov * DEG) / 2) * Math.min(1, availAspect)));
    const f = p.flyTo;
    if (s.form === "flat") {
      const z = Math.max(globeZ, fitZ);
      if (f) {
        camLook.current.set(f.lon * DEG * FLAT_K, f.lat * DEG * FLAT_K, 0);
        camPos.current.set(camLook.current.x, camLook.current.y, z * 0.45);
      } else {
        camLook.current.set(0, 0, 0);
        camPos.current.set(0, 0, z);
      }
    } else {
      camLook.current.set(0, 0, 0);
      if (f) {
        // Fly to the country: longitude comes from spinning the globe (below), latitude from
        // tilting the camera up/down to it, and a closer distance.
        const lat = THREE.MathUtils.clamp(f.lat, -55, 62) * DEG;
        const d = globeZ * 0.8;
        camPos.current.set(0, Math.sin(lat) * d, Math.cos(lat) * d);
      } else camPos.current.set(0, 0, globeZ);
    }
    camGliding.current = true;
  }, [s.form, size.width, size.height, p.viewShiftPx, p.flyTo, camera]);

  // Spin the globe so the selected country's longitude faces the camera.
  useEffect(() => {
    if (!p.flyTo) return;
    const st = state.current;
    let target = -p.flyTo.lon * DEG;
    while (target - st.spin > Math.PI) target -= 2 * Math.PI;
    while (target - st.spin < -Math.PI) target += 2 * Math.PI;
    st.focusSpin = target;
    st.lastInteract = st.now;
  }, [p.flyTo]);

  // Centre the globe in the space an open panel leaves: to its left, or above it on phones (below
  // the top bar). The globe glides there (in useFrame); `at` is null until the first frame.
  const shift = useRef({ x: 0, y: 0, at: null as { x: number; y: number; w: number; h: number } | null });
  useEffect(() => {
    shift.current.x = p.viewShiftPx;
    shift.current.y = p.coveredBottom ? Math.max(0, (p.coveredBottom * size.height - PHONE_TOP_BAR) / 2) : p.liftPx;
  }, [p.viewShiftPx, p.coveredBottom, p.liftPx, size.height]);

  const tmp = useMemo(() => new THREE.Vector3(), []);
  const tmp2 = useMemo(() => new THREE.Vector3(), []);

  useFrame((three, dt) => {
    const st = state.current;
    const now = three.clock.elapsedTime;
    st.now = now;

    // Make room for an open panel.
    const sh = shift.current;
    const { width: w, height: h } = size;
    if (!sh.at || sh.at.x !== sh.x || sh.at.y !== sh.y || sh.at.w !== w || sh.at.h !== h) {
      const glide = (from: number | undefined, to: number) => (from === undefined || s.reducedMotion || Math.abs(from - to) < 0.5 ? to : THREE.MathUtils.damp(from, to, 6, dt));
      sh.at = { x: glide(sh.at?.x, sh.x), y: glide(sh.at?.y, sh.y), w, h };
      (three.camera as THREE.PerspectiveCamera).setViewOffset(w, h, sh.at.x, sh.at.y, w, h); // also updates the camera
    }

    if (st.start < 0) st.start = now;
    const u = dotMat.uniforms;

    // Assembly (≈1.5 s), skipped with reduced motion.
    u.uAssemble.value = s.reducedMotion ? 1 : Math.min(1, (now - st.start) / 1.6);
    u.uTime.value = now;
    u.uShimmer.value = s.reducedMotion ? 0 : 1;

    // Globe ↔ flat morph.
    const target = s.form === "flat" ? 1 : 0;
    st.morph = s.reducedMotion ? target : THREE.MathUtils.damp(st.morph, target, 5, dt);
    if (Math.abs(st.morph - target) < 0.001) st.morph = target;

    // Slow rotation; pauses on hover/drag, resumes after ~10 s idle.
    const idle = now - st.lastInteract > 10 && !st.hovering && !st.dragging && p.selectedGroup < 0;
    u.uSelectedGroup.value = p.selectedGroup;
    if (st.focusSpin !== null) {
      st.spin = s.reducedMotion ? st.focusSpin : THREE.MathUtils.damp(st.spin, st.focusSpin, 3, dt);
      if (Math.abs(st.spin - st.focusSpin) < 0.002) st.focusSpin = null;
      st.lastInteract = now;
    } else if (s.rotate && !s.reducedMotion && s.form === "globe" && idle && u.uAssemble.value >= 1) st.spin += dt * (0.02 + 0.13 * s.speed);

    // Color cross-fade.
    colorMix.current = Math.min(1, colorMix.current + dt / 0.45);
    u.uColorMix.value = colorMix.current;

    // Apparent spacing of neighbouring grid dots on screen → how many rows/columns to skip.
    const cam = camera as THREE.PerspectiveCamera;
    const dist = camera.position.distanceTo(controls.current?.target ?? tmp.set(0, 0, 0));
    const pxPerUnit = size.height / (2 * Math.max(0.2, st.morph > 0.5 ? dist : dist - 1) * Math.tan((cam.fov * DEG) / 2));
    const spacingPx = 0.5 * DEG * (st.morph > 0.5 ? FLAT_K : 1) * pxPerUnit;
    u.uGridStep.value = spacingPx >= 2.4 ? 1 : spacingPx >= 1.2 ? 2 : 3;

    u.uMorph.value = st.morph;
    u.uSpin.value = st.spin;
    u.uPointSize.value = s.pointSize;
    u.uPixelRatio.value = gl.getPixelRatio();
    u.uDensity.value = s.density;
    u.uRegion.value = s.region;
    u.uHideUncovered.value = s.hideUncovered ? 1 : 0;
    for (const m of [borderMat, arcMat, streamMat]) {
      m.uniforms.uMorph.value = st.morph;
      m.uniforms.uSpin.value = st.spin;
      m.uniforms.uTime.value = now;
    }
    streamMat.uniforms.uPixelRatio.value = gl.getPixelRatio();
    borderMat.uniforms.uOpacity.value = s.borders ? 0.22 : 0;
    atmoMat.uniforms.uOpacity.value = s.atmosphere ? (1 - st.morph) * u.uAssemble.value : 0;

    if (controls.current) {
      controls.current.enableRotate = s.form === "globe";
      controls.current.enablePan = s.form === "flat";
      if (camGliding.current) {
        const k = s.reducedMotion ? 1 : 1 - Math.exp(-4 * dt);
        camera.position.lerp(camPos.current, k);
        controls.current.target.lerp(camLook.current, k);
        controls.current.update();
        if (camera.position.distanceTo(camPos.current) < 0.002 && controls.current.target.distanceTo(camLook.current) < 0.002) camGliding.current = false;
      }
    }

    // Labels: project anchors to screen, hide those on the far side.
    const els = p.labelEls.current;
    if (els) {
      for (const l of p.labels) {
        const el = els.get(l.key);
        if (!el) continue;
        placeAt(l.lat, l.lon, st.spin, st.morph, tmp);
        tmp2.copy(tmp).normalize();
        const viewDir = camera.position.clone().sub(tmp).normalize();
        const facingV = st.morph > 0.5 ? 1 : tmp2.dot(viewDir);
        tmp.project(camera);
        const x = (tmp.x * 0.5 + 0.5) * size.width;
        const y = (-tmp.y * 0.5 + 0.5) * size.height;
        const vis = facingV > 0.15 && u.uAssemble.value >= 1 ? Math.min(1, (facingV - 0.15) * 4) : 0;
        el.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        el.style.opacity = vis.toFixed(2);
      }
    }
  });

  // ---------------- picking ----------------
  const pick = (e: ThreeEvent<PointerEvent>) => {
    const st = state.current;
    if (st.morph > 0.02 && st.morph < 0.98) return p.onHover(null);
    const pt = e.point;
    let lat: number;
    let lon: number;
    if (st.morph < 0.5) {
      const v = pt.clone().normalize();
      lat = Math.asin(v.y) / DEG;
      lon = (Math.atan2(v.x, v.z) - st.spin) / DEG;
    } else {
      lat = pt.y / FLAT_K / DEG;
      lon = pt.x / FLAT_K / DEG;
    }
    lon = ((((lon + 180) % 360) + 360) % 360) - 180;
    const dot = nearestDot(p.geo, lat, lon);
    if (dot < 0) {
      dotMat.uniforms.uHoverGroup.value = -1;
      dotMat.uniforms.uHoverCountry.value = -1;
      return p.onHover(null);
    }
    const shape = p.geo.country[dot];
    const group = p.groupOfShape[shape];
    dotMat.uniforms.uHoverGroup.value = group;
    dotMat.uniforms.uHoverCountry.value = shape;
    p.onHover({ dot, shape, group, x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY });
  };
  const click = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return; // a drag, not a click
    const st = state.current;
    if (st.morph > 0.02 && st.morph < 0.98) return;
    const pt = e.point;
    let lat: number;
    let lon: number;
    if (st.morph < 0.5) {
      const v = pt.clone().normalize();
      lat = Math.asin(v.y) / DEG;
      lon = (Math.atan2(v.x, v.z) - st.spin) / DEG;
    } else {
      lat = pt.y / FLAT_K / DEG;
      lon = pt.x / FLAT_K / DEG;
    }
    lon = ((((lon + 180) % 360) + 360) % 360) - 180;
    const dot = nearestDot(p.geo, lat, lon);
    const shape = dot >= 0 ? p.geo.country[dot] : -1;
    const group = shape >= 0 ? p.groupOfShape[shape] : -1;
    p.onSelect(group >= 0 ? { group, shape } : null);
  };
  const touch = () => (state.current.lastInteract = state.current.now);
  const leave = () => {
    state.current.hovering = false;
    touch();
    dotMat.uniforms.uHoverGroup.value = -1;
    dotMat.uniforms.uHoverCountry.value = -1;
    p.onHover(null);
  };

  return (
    <>
      <OrbitControls
        ref={controls as never}
        enableDamping
        dampingFactor={0.08}
        rotateSpeed={0.45}
        zoomSpeed={0.6}
        minDistance={1.6}
        maxDistance={7}
        onStart={() => {
          camGliding.current = false;
          state.current.dragging = true;
          touch();
        }}
        onEnd={() => {
          state.current.dragging = false;
          touch();
        }}
      />
      <points geometry={dotGeo} material={dotMat} frustumCulled={false} />
      <lineSegments geometry={borderGeo} material={borderMat} frustumCulled={false} />
      {s.arcs && p.arcs.length > 0 && (
        <>
          <lineSegments geometry={arcGeo} material={arcMat} frustumCulled={false} />
          <points geometry={streamGeo} material={streamMat} frustumCulled={false} />
        </>
      )}
      <mesh material={atmoMat} scale={1.16} renderOrder={-1}>
        <sphereGeometry args={[1, 64, 64]} />
      </mesh>
      {/* Invisible pick targets: a sphere for the globe, a plane for the flat map. */}
      <mesh
        visible={s.form === "globe"}
        raycast={s.form === "globe" ? THREE.Mesh.prototype.raycast : () => null}
        onClick={(e) => s.form === "globe" && click(e)}
        onPointerMove={(e) => {
          if (s.form !== "globe") return;
          state.current.hovering = true;
          touch();
          pick(e);
        }}
        onPointerOut={leave}
      >
        <sphereGeometry args={[1, 48, 48]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>
      <mesh
        visible={s.form === "flat"}
        raycast={s.form === "flat" ? THREE.Mesh.prototype.raycast : () => null}
        onClick={(e) => s.form === "flat" && click(e)}
        onPointerMove={(e) => {
          if (s.form !== "flat") return;
          state.current.hovering = true;
          touch();
          pick(e);
        }}
        onPointerOut={leave}
      >
        <planeGeometry args={[2 * Math.PI * FLAT_K, Math.PI * FLAT_K]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} side={THREE.DoubleSide} />
      </mesh>
    </>
  );
}
