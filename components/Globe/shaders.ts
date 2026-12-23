/**
 * GLSL for the particle globe. Every layer (dots, borders, carry arcs) places its vertices with the
 * same `placeAt()` so they morph together between the globe and the flat map:
 *   globe: unit sphere, longitude shifted by uSpin (the slow auto-rotation)
 *   flat:  equirectangular plane, x = lon, y = lat (scaled by FLAT_K)
 */
export const FLAT_K = 0.62;

const PLACE = /* glsl */ `
  uniform float uMorph;  // 0 = globe, 1 = flat map
  uniform float uSpin;   // radians of auto-rotation (globe only)
  const float PI = 3.141592653589793;
  const float FLAT_K = ${FLAT_K.toFixed(3)};
  vec3 spherePos(vec2 ll, float r) {
    float lat = ll.x; float lon = ll.y + uSpin;
    return r * vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
  }
  vec3 flatPos(vec2 ll, float lift) {
    return vec3(ll.y * FLAT_K, ll.x * FLAT_K, lift * 0.35);
  }
  vec3 placeAt(vec2 ll, float lift) {
    return mix(spherePos(ll, 1.0 + lift), flatPos(ll, lift), uMorph);
  }
  // How much a globe point faces the camera (1 = front, <0 = back); flat map always faces.
  float facing(vec2 ll, vec3 viewPos) {
    vec3 n = normalize(normalMatrix * spherePos(ll, 1.0));
    float f = dot(n, normalize(-viewPos));
    return mix(f, 1.0, uMorph);
  }
`;

export const dotVertex = /* glsl */ `
  ${PLACE}
  attribute vec2 aLatLon;
  attribute vec3 aColor;
  attribute vec3 aColorPrev;
  attribute float aGroup;    // currency index, -1 uncovered, -2 ocean
  attribute float aCountry;  // shape index
  attribute float aStyle;    // 0 uncovered, 1 value, 2 no-data ring, 3 ocean
  attribute float aRegion;   // 0 none, 1..4
  attribute float aRand;
  attribute float aKind;     // 0 grid, 1 small-country cluster, 2 ocean

  uniform float uTime;
  uniform float uAssemble;   // 0 scattered → 1 assembled
  uniform float uPointSize;
  uniform float uPixelRatio;
  uniform float uDensity;
  uniform float uColorMix;
  uniform float uHoverGroup;
  uniform float uHoverCountry;
  uniform float uRegion;
  uniform float uHideUncovered;
  uniform float uShimmer;
  uniform float uGridStep;   // 1 = every grid dot; 2/3 = every 2nd/3rd row and column (zoomed out)
  uniform float uSelectedGroup; // currency index of the opened country panel, -1 = none

  varying vec3 vColor;
  varying float vAlpha;
  varying float vRing;

  void main() {
    vec3 target = placeAt(aLatLon, 0.0);
    // Assembly: each dot drifts in from a scattered start, staggered by its random seed.
    vec3 scatter = normalize(vec3(sin(aRand * 91.7 + 1.3), cos(aRand * 47.3), sin(aRand * 13.1 + 4.0))) * (2.4 + aRand * 2.6);
    float t = clamp(uAssemble * 1.35 - aRand * 0.35, 0.0, 1.0);
    t = 1.0 - pow(1.0 - t, 3.0);
    vec3 pos = mix(scatter, target, t);

    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;

    float covered = step(-0.5, aGroup);
    bool hovered = (uHoverGroup > -0.5 && abs(aGroup - uHoverGroup) < 0.5) ||
                   (uHoverGroup < -0.5 && uHoverCountry > -0.5 && abs(aCountry - uHoverCountry) < 0.5);

    float size = uPointSize;
    float alpha = 1.0;
    if (aStyle < 0.5) { size *= 0.7; alpha = 0.3 * (1.0 - uHideUncovered); }           // uncovered
    else if (aStyle > 2.5) { size *= 0.55; alpha = 0.22 * (1.0 - uHideUncovered * 0.6); } // ocean
    else if (aStyle > 1.5) { alpha = 0.85; }                                            // no-data ring

    // Region highlight dims covered countries outside the region.
    if (uRegion > 0.5 && covered > 0.5 && abs(aRegion - uRegion) > 0.5) alpha *= 0.22;
    // An open country panel dims every other country (SPEC.md §10).
    bool selected = uSelectedGroup > -0.5 && abs(aGroup - uSelectedGroup) < 0.5;
    if (uSelectedGroup > -0.5 && !selected) alpha *= covered > 0.5 ? 0.2 : 0.55;
    if (selected) { size *= 1.15; }
    if (hovered) { size *= 1.35; alpha = min(1.0, alpha * 1.6 + 0.25); }

    // Point density: thin out grid dots (small-country clusters always stay).
    if (aKind < 0.5 && aRand > uDensity) alpha = 0.0;
    // Zoomed out, dots would sit ~1 px apart and shimmer (moiré): keep every Nth row and column
    // of the 0.5° grid instead, with larger dots, so it still reads as a tidy dot grid.
    if (uGridStep > 1.5 && aKind < 0.5) {
      float row = floor((aLatLon.x * 180.0 / PI + 90.0) / 0.5 + 0.001);
      float col = floor((aLatLon.y * 180.0 / PI + 180.0) * cos(aLatLon.x) / 0.5 + 0.001);
      if (mod(row, uGridStep) > 0.5 || mod(col, uGridStep) > 0.5) alpha = 0.0;
      size *= uGridStep * 0.85;
    }

    float shimmer = 1.0 - uShimmer * 0.18 * (0.5 + 0.5 * sin(uTime * 1.6 + aRand * 40.0));
    float f = facing(aLatLon, mv.xyz);
    alpha *= smoothstep(-0.08, 0.28, f) * shimmer * (0.35 + 0.65 * t);

    vColor = mix(aColorPrev, aColor, uColorMix) * (hovered ? 1.35 : 1.0);
    vAlpha = alpha;
    vRing = aStyle > 1.5 && aStyle < 2.5 ? 1.0 : 0.0;
    gl_PointSize = alpha > 0.0 ? size * uPixelRatio * (3.2 / -mv.z) : 0.0;
  }
`;

export const dotFragment = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vRing;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float core = smoothstep(0.5, 0.12, d);
    float glow = exp(-d * d * 18.0) * 0.55;
    float shape = core * 0.75 + glow;
    if (vRing > 0.5) shape = smoothstep(0.5, 0.36, d) * smoothstep(0.14, 0.26, d);
    gl_FragColor = vec4(vColor * shape, vAlpha * shape);
  }
`;

export const lineVertex = /* glsl */ `
  ${PLACE}
  attribute vec2 aLatLon;
  attribute float aLift;
  attribute float aT;        // 0..1 along an arc (arcs only)
  varying float vFacing;
  varying float vT;
  void main() {
    vec3 pos = placeAt(aLatLon, aLift);
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;
    vFacing = facing(aLatLon, mv.xyz) + aLift * 3.0; // lifted arcs stay visible over the limb
    vT = aT;
  }
`;

export const lineFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uTime;
  uniform float uDash;       // 1 = draw a travelling highlight (arcs)
  varying float vFacing;
  varying float vT;
  void main() {
    float a = uOpacity * smoothstep(-0.05, 0.25, vFacing);
    if (uDash > 0.5) a *= 0.35 + 0.65 * smoothstep(0.0, 0.15, vT) * smoothstep(1.0, 0.85, vT);
    gl_FragColor = vec4(uColor * a, a);
  }
`;

export const streamVertex = /* glsl */ `
  ${PLACE}
  attribute vec2 aFrom;
  attribute vec2 aTo;
  attribute float aPhase;
  attribute float aHeight;
  attribute float aSpeed;
  uniform float uTime;
  uniform float uPixelRatio;
  varying float vAlpha;
  // Spherical interpolation between two lat/lon points.
  vec2 slerpLatLon(vec2 a, vec2 b, float t) {
    vec3 pa = vec3(cos(a.x) * sin(a.y), sin(a.x), cos(a.x) * cos(a.y));
    vec3 pb = vec3(cos(b.x) * sin(b.y), sin(b.x), cos(b.x) * cos(b.y));
    float om = acos(clamp(dot(pa, pb), -1.0, 1.0));
    vec3 p = (sin((1.0 - t) * om) * pa + sin(t * om) * pb) / max(sin(om), 1e-4);
    return vec2(asin(clamp(p.y, -1.0, 1.0)), atan(p.x, p.z));
  }
  void main() {
    float t = fract(aPhase + uTime * aSpeed);
    vec2 ll = slerpLatLon(aFrom, aTo, t);
    float lift = aHeight * sin(PI * t);
    vec3 pos = placeAt(ll, lift);
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;
    vAlpha = smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.9, t) * smoothstep(-0.05, 0.25, facing(ll, mv.xyz) + lift * 3.0);
    gl_PointSize = 5.0 * uPixelRatio * (3.2 / -mv.z);
  }
`;

export const streamFragment = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float s = exp(-d * d * 14.0);
    gl_FragColor = vec4(uColor * s, s * vAlpha);
  }
`;

export const atmosphereVertex = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

// The halo is drawn on the back faces of a sphere 1.16× the globe. There is no solid globe in front
// of it, so each pixel works out exactly how close its line of sight passes to the globe's centre
// (d, in globe radii; perspective-correct): glow peaks at the globe's edge (d = 1), fades out by
// d = 1.16, with only a faint inner rim over the dots.
export const atmosphereFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec3 vWorld;
  void main() {
    vec3 ray = normalize(vWorld - cameraPosition);
    float d = length(cross(cameraPosition, ray));
    float outer = d >= 1.0 ? pow(clamp(1.0 - (d - 1.0) / 0.16, 0.0, 1.0), 2.4) : 0.0;
    float inner = d < 1.0 ? smoothstep(0.78, 1.0, d) * 0.22 : 0.0;
    float i = (outer * 0.85 + inner) * uOpacity;
    gl_FragColor = vec4(uColor * i, i);
  }
`;
