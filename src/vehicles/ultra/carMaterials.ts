import { collectorGLSL } from '../../transit/tramWireHeight';
// Povrchy vozidel Ultra v jednom shaderu: lak s čirou vrstvou a kovovými vločkami, sklo, chrom, guma, svítilny, SPZ.
// Číslo materiálu nese vrchol (`aInfo.x`), barvu laku a stav světel vůz. V laku a skle se zrcadlí obloha ze společné mapy
// odlesků (docs/ULTRA.md) a před ní pomyslná ulice s okny, která se při jízdě posouvá; mapa sama domy kolem vozu nezná.
import * as THREE from 'three';
import { applyLampLight } from '../../world/lampLight';
import { nightOnly } from '../../world/nightVariant';
import { surfaceUniforms } from '../../world/surfaceWeather';
import { INNER, MAT } from './parts';
import { SCREEN_GLOW, SCREEN_TINT, SCREEN_X, screenFalloff } from './screenGlow';
import { STEER_RATIO } from './steeringRim';
import { HUB_CODE, WHEEL_SCALE, wheelTable } from './shellPack';

/** barva (lineární), drsnost | kovovost, čirá vrstva */
const TABLE: Record<keyof typeof MAT, readonly [number, number, number, number, number, number]> = {
  PAINT: [1, 1, 1, 0.42, 0.25, 1], GLOSS: [0.008, 0.009, 0.01, 0.35, 0, 1], PLASTIC: [0.022, 0.023, 0.025, 0.72, 0, 0], GAP: [0.004, 0.004, 0.004, 0.95, 0, 0],
  UNDER: [0.008, 0.008, 0.008, 0.95, 0, 0], CHROME: [0.72, 0.73, 0.75, 0.12, 1, 0], RUBBER: [0.014, 0.014, 0.015, 0.86, 0, 0], RIM: [0.4, 0.41, 0.43, 0.3, 0.85, 0.6],
  DISC: [0.3, 0.29, 0.28, 0.38, 0.9, 0], HOUSING: [0.16, 0.165, 0.175, 0.28, 0.8, 0.3], HEAD: [0.3, 0.33, 0.38, 0.1, 0.6, 1], DRL: [0.5, 0.52, 0.55, 0.25, 0, 1],
  TAIL: [0.34, 0.006, 0.008, 0.25, 0, 1], BRAKE: [0.42, 0.01, 0.01, 0.25, 0, 1], BLINK: [0.5, 0.16, 0.02, 0.3, 0, 1], REVERSE: [0.5, 0.48, 0.48, 0.3, 0, 1],
  PLATE: [0.72, 0.72, 0.7, 0.42, 0, 0.2], TRIM_DARK: [0.036, 0.036, 0.039, 0.8, 0, 0], SEAT: [0.055, 0.057, 0.064, 0.9, 0, 0], MIRROR: [0.8, 0.82, 0.84, 0.04, 1, 0],
  GRILLE: [0.012, 0.012, 0.013, 0.4, 0, 0.5], GLASS: [0.01, 0.014, 0.013, 0.06, 0, 0], GLASS_DARK: [0.004, 0.005, 0.005, 0.06, 0, 0], COVER: [0, 0, 0, 0.05, 0, 0],
  FRIT: [0.004, 0.004, 0.005, 0.2, 0, 1], REFLECTOR: [0.35, 0.01, 0.01, 0.3, 0, 1], SCREEN: [0.01, 0.02, 0.03, 0.2, 0, 1], ACCENT: [0.6, 0.6, 0.6, 0.4, 0, 1],
  ROOF_SIGN: [0.9, 0.62, 0.05, 0.4, 0, 0.6], TRIM_SOFT: [0.058, 0.059, 0.063, 0.62, 0, 0], GAUGE: [0.004, 0.005, 0.006, 0.25, 0, 0.6], LINER: [0.3, 0.29, 0.27, 0.95, 0, 0],
  LAK_RED: [0.52, 0.018, 0.014, 0.4, 0, 1], LAK_CREAM: [0.76, 0.66, 0.47, 0.42, 0, 1], LAK_WHITE: [0.76, 0.77, 0.76, 0.42, 0, 1], LAK_GREY: [0.22, 0.23, 0.24, 0.6, 0, 0.3], LAK_SILVER: [0.5, 0.52, 0.54, 0.35, 0.4, 1],
  LAK_DARK: [0.05, 0.055, 0.06, 0.6, 0, 0.3], LAK_BLUE: [0.025, 0.12, 0.36, 0.4, 0, 1], LAK_WINE: [0.2, 0.012, 0.02, 0.4, 0, 1], BELLOWS: [0.03, 0.03, 0.032, 0.85, 0, 0],
  WALL: [0.5, 0.5, 0.48, 0.6, 0, 0], FLOOR: [0.075, 0.08, 0.085, 0.8, 0, 0], CABIN_LIGHT: [0.8, 0.8, 0.78, 0.6, 0, 0], POLE: [0.75, 0.48, 0.03, 0.35, 0, 0.5], SEAT_RED: [0.28, 0.02, 0.025, 0.85, 0, 0], SEAT_BLUE: [0.03, 0.07, 0.2, 0.85, 0, 0],
  DASH: [0.05, 0.051, 0.055, 0.68, 0, 0], LEATHER: [0.042, 0.04, 0.04, 0.5, 0, 0], WHEEL_WRAP: [0.034, 0.033, 0.034, 0.46, 0, 0], BACKLIT: [0.03, 0.03, 0.032, 0.55, 0, 0], NAV: [0.2, 0.2, 0.2, 0.2, 0, 1],
  STEEL: [0.28, 0.285, 0.29, 0.5, 0.7, 0], ROOF_GEAR: [0.42, 0.43, 0.44, 0.65, 0, 0], INSULATOR: [0.25, 0.07, 0.03, 0.25, 0, 0.6], WOOD: [0.17, 0.075, 0.03, 0.4, 0, 0.6],
  BEACON: [0.012, 0.04, 0.3, 0.12, 0, 1], BEACON_ON: [0.02, 0.1, 0.6, 0.12, 0, 1], SIGNAL_LIME: [0.55, 0.72, 0.02, 0.45, 0, 0.5], SIGNAL_RED: [0.72, 0.06, 0.02, 0.45, 0, 0.5], SIGNAL_GREEN: [0.008, 0.12, 0.06, 0.4, 0, 0.8], SHUTTER: [0.42, 0.43, 0.44, 0.42, 0.75, 0],
  SEAM: [0.004, 0.004, 0.004, 0.95, 0, 0],
};
/** velikost bodu obrazu na karoserii (m), od které spára slábne a kde splyne s lakem */
const SEAM_FADE = [0.0045, 0.026] as const;
const rows = Object.entries(MAT).sort((a, b) => a[1] - b[1]).map(([k]) => TABLE[k as keyof typeof MAT]);
const vec = (n: number, v: readonly number[]) => `vec${n}(${v.map((x) => x.toFixed(4)).join(', ')})`;
const TABLES = `const vec4 CAR_A[${rows.length}] = vec4[](${rows.map((r) => vec(4, r.slice(0, 4))).join(', ')});
const vec2 CAR_B[${rows.length}] = vec2[](${rows.map((r) => vec(2, r.slice(4))).join(', ')});`;

/** znaky tabulky v jednom řádku; písmena Q a W české značky nemají, takže tabulka nemůže patřit skutečnému autu */
const GLYPHS = '0123456789AQW';
let glyphs: THREE.Texture | null = null;
function glyphTexture(): THREE.Texture {
  if (glyphs) return glyphs;
  const w = 48, h = 80, c = document.createElement('canvas');
  c.width = w * GLYPHS.length; c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, h);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 78px "DIN Alternate", "Roboto Condensed", "Arial Narrow", Arial, sans-serif';
  [...GLYPHS].forEach((ch, i) => { g.save(); g.translate((i + 0.5) * w, h * 0.54); g.scale(Math.min(1, (w - 8) / g.measureText(ch).width), 1); g.fillText(ch, 0, 0); g.restore(); });
  glyphs = new THREE.CanvasTexture(c);
  glyphs.anisotropy = 8; glyphs.userData.shared = true;
  return glyphs;
}

export const CAR_ENV = /* glsl */ `
float carHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
${nightOnly('uniform vec3 uLampK;')}
/**
 * co se v karoserii zrcadlí ve směru d: vozovka, řada domů po obou stranách a nad nimi obloha. Vestavěný lesk z mapy
 * odlesků materiály vynechávají (viz skipEnvSpecular), takže se obloha započte jen tady.
 */
vec3 carEnv(vec3 p, vec3 viewDir, vec3 n, float rough) {
  vec3 d = inverseTransformDirection(reflect(-viewDir, n), viewMatrix);
  #ifdef CAR_ROOM
    // uvnitř vozu metra: dva stropní světelné pásy, světlé stěny a tmavá podlaha
    float rise = max(2.28 - vCarP.y, 0.0) / max(d.y, 0.03), lane = abs(vCarP.x + dot(d.xz, vec2(vCarDir.y, -vCarDir.x)) * rise);
    float strip = (1.0 - smoothstep(0.07, 0.1 + rough * 0.6, abs(lane - 0.62))) * smoothstep(0.02, 0.12, d.y) / (1.0 + rough * 5.0);
    return mix(vec3(0.05, 0.048, 0.045), vec3(0.3, 0.285, 0.25), smoothstep(-0.35, 0.35 + rough, d.y)) + vec3(2.6, 2.4, 2.0) * strip;
  #else
  #ifdef USE_ENVMAP
    // Domy při obzoru mapy nahrazuje ulice níž, obloha se proto bere až nad nimi. Volání se směrem místo normály čte přímo směr s.
    vec3 s = normalize((viewMatrix * vec4(d.x, max(d.y, 0.0) + 0.42 * exp(-4.0 * max(d.y, 0.0)), d.z, 0.0)).xyz);
    vec3 sky = getIBLRadiance(s, s, max(rough, 0.03)) * 1.35;
  #else
    // než se mapa odlesků připraví: přechod od barvy mlhy k zenitu
    #ifdef USE_FOG
      vec3 horizon = fogColor;
    #else
      vec3 horizon = vec3(0.55, 0.68, 0.85);
    #endif
    float peak = max(horizon.r, max(horizon.g, horizon.b)), low = min(horizon.r, min(horizon.g, horizon.b));
    vec3 zenith = horizon * mix(vec3(0.85), vec3(0.42, 0.62, 0.95), smoothstep(0.02, 0.2, (peak - low) / max(peak, 1e-3)));
    vec3 sky = mix(horizon, zenith, smoothstep(0.05, 0.75, d.y));
  #endif
  vec3 amb = vec3(0.0), sun = vec3(0.0), sunDir = vec3(0.0, 1.0, 0.0);
  #if NUM_HEMI_LIGHTS > 0
    amb = hemisphereLights[0].skyColor * RECIPROCAL_PI;
  #endif
  // domy a vozovka v noci svítí stejně jako okolí vozu
  ${nightOnly('amb += vLampL * 0.8;')}
  #if NUM_DIR_LIGHTS > 0
    sun = directionalLights[0].color * RECIPROCAL_PI;
    sunDir = inverseTransformDirection(directionalLights[0].direction, viewMatrix);
  #endif
  // Ulice běží podél vozu: domy stojí po obou bocích, dopředu a dozadu je volno, takže kapotu, střechu i čelní sklo
  // vyplní obloha. Nízké průčelí nechá oblohu vidět i na bocích.
  float across = dot(d.xz, vec2(vCarDir.y, -vCarDir.x)), along = dot(d.xz, vCarDir);
  float t = 16.0 / max(abs(across), 0.02);
  float u = dot(p.xz, vCarDir) + along * t, h = 1.0 + d.y * t;
  float cell = floor(u / 17.0), seed = carHash(vec2(cell, sign(across) + 5.0));
  float top = 4.5 + 3.0 * seed, blur = 0.5 + rough * 9.0 + fwidth(h) + 3.0 * max(d.y, 0.0);
  vec3 wallN = vec3(-vCarDir.y, 0.0, vCarDir.x) * sign(across);
  vec3 tone = mix(vec3(0.6, 0.53, 0.43), vec3(0.56, 0.55, 0.54), fract(seed * 7.0)) * (0.85 + 0.25 * fract(seed * 13.0));
  // Bez denní mřížky tmavých oken (pane), která na laku a nad podběhy dělala hranaté skvrny;
  // průměrné ztmavení stěny (0.11) i noční rozsvícená okna zůstávají.
  tone *= 0.89;
  vec3 wall = tone * (amb + sun * max(dot(wallN, sunDir), 0.0)), lamps = vec3(0.0);
  // noc: rozsvícená okna, výlohy v přízemí a pouliční lampy u obrubníku; jen kde lampy opravdu svítí
  ${nightOnly(`vec2 win = abs(fract(vec2(u / 2.7, h / 3.3)) - 0.5);
  float fine = clamp(1.5 - 1.2 * max(fwidth(u), fwidth(h)) - rough * 4.0, 0.0, 1.0) * (1.0 - smoothstep(0.12, 0.45, d.y));
  float pane = (1.0 - smoothstep(0.15, 0.24, win.x)) * (1.0 - smoothstep(0.24, 0.33, win.y)) * step(0.5, h);
  float town = min(uLampK.x, 1.0) * smoothstep(0.0, 0.03, dot(vLampL, vec3(0.4)));
  if (town > 0.0) {
    vec2 id = floor(vec2(u / 2.7, h / 3.3)); float r = carHash(id + sign(across) * 31.0), shop = step(id.y, 0.5) * step(0.45, fract(seed * 5.0));
    float shopPane = (1.0 - smoothstep(0.38, 0.46, win.x)) * smoothstep(0.5, 0.7, h) * (1.0 - smoothstep(2.7, 3.0, h));
    float lit = mix(pane * step(r, 0.42), shopPane, shop), mean = mix(0.08, 0.5, shop) * step(0.0, h);
    wall += town * mix(mean, lit, fine) * mix(vec3(0.95, 0.62, 0.3), vec3(1.0, 0.82, 0.56), max(shop, step(0.3, r))) * mix(0.9 + 0.9 * fract(r * 9.0), 1.5, shop);
    float t2 = 6.5 / max(abs(across), 0.02), u2 = dot(p.xz, vCarDir) + along * t2;
    vec2 o = vec2((fract(u2 / 26.0 + 0.37 * step(0.0, across)) - 0.5) * 26.0, 1.0 + d.y * t2 - 5.4);
    float size = 0.22 + rough * 5.0 + 0.5 * max(fwidth(o.x), fwidth(o.y));
    lamps = town * vec3(1.0, 0.74, 0.42) * (exp(-dot(o, o) / (size * size)) * 0.7 / (size * size + 0.03) + 0.2 * exp(-length(o) * 0.9)) * smoothstep(90.0, 40.0, t2);
  }`)}
  vec3 col = lamps + mix(wall, sky, max(smoothstep(top - blur, top + blur, h), smoothstep(60.0, 140.0, t)));
  vec3 road = vec3(0.2, 0.19, 0.18) * (amb + sun * max(sunDir.y, 0.0) * 0.6);
  return mix(road, col, smoothstep(-0.03 - rough, 0.03 + rough, d.y + 0.02));
  #endif
}`;

/** lesk z mapy odlesků přidává `carEnv`; vestavěný by oblohu započetl podruhé */
const skipEnvSpecular = (fragment: string): string => fragment.replace('#include <lights_fragment_maps>', '');

export interface CarLook {
  paint: { value: THREE.Color };
  /** tlumená, obrysová, brzdová, zpátečka */ lampA: { value: THREE.Vector4 };
  /** blinkr vlevo (+x), vpravo, denní svícení, semínko tabulky */ lampB: { value: THREE.Vector4 };
}
export const carLook = (paint: THREE.Color, seed: number): CarLook => ({
  paint: { value: paint.clone() }, lampA: { value: new THREE.Vector4() }, lampB: { value: new THREE.Vector4(0, 0, 0, seed) },
});


type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];

/** `look` = jedno auto s vlastními uniformy; bez něj dávka aut s údaji v textuře poškození (UltraCars) */
function vertexCode(sh: Shader, look: CarLook | null): void {
  if (look) Object.assign(sh.uniforms, { uPaint: look.paint, uLampA: look.lampA, uLampB: look.lampB });
  sh.uniforms.uGlyphs = { value: glyphTexture() };
  sh.uniforms.uSnowTop = surfaceUniforms.uSnowTop;
  sh.uniforms.uWheels = { value: wheelTable };
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>
attribute vec4 aInfo;
#define aMat aInfo.x
flat varying int vMat; varying vec2 vCarUv; varying vec3 vCarW; varying vec3 vCarP; flat varying float vCarSide; flat varying vec3 vPaint; flat varying vec4 vLampA; flat varying vec4 vLampB; flat varying vec4 vCarX; flat varying vec2 vCarDir; flat varying float vInner; flat varying vec2 vScreen;
${look ? 'uniform vec3 uPaint; uniform vec4 uLampA; uniform vec4 uLampB;' : `uniform highp sampler2D uWheels;
#define aWheel texelFetch(uWheels, ivec2(int(aInfo.w + 0.5), 0), 0)
// normála dávky je osmistěnná ve dvou složkách (octNormal v shellPack.ts)
vec3 carOct(vec2 e) {
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y)); float t = max(-n.z, 0.0);
  n.x += n.x >= 0.0 ? -t : t; n.y += n.y >= 0.0 ? -t : t;
  return normalize(n);
}
vec3 carWheel(vec3 v, vec4 sc) {
  if (aWheel.w > ${(3.5 / WHEEL_SCALE).toFixed(4)}) return v;
  if (aWheel.w > ${(2.5 / WHEEL_SCALE).toFixed(4)}) {
    // volant: víc otáček než kola, kolem skloněné osy sloupku
    float a = -atan(sc.z, sc.w) * ${STEER_RATIO.toFixed(1)}; float tilt = (aWheel.w * ${WHEEL_SCALE.toFixed(1)} - ${HUB_CODE.toFixed(1)}) * 2.0; vec3 k = vec3(0.0, -sin(tilt), cos(tilt));
    return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - cos(a));
  }
  v.yz = mat2(sc.y, sc.x, -sc.x, sc.y) * v.yz;
  if (aWheel.w > ${(1.5 / WHEEL_SCALE).toFixed(4)}) v.xz = mat2(sc.w, -sc.z, sc.z, sc.w) * v.xz;
  return v;
}`}`)
    .replace('#include <project_vertex>', `#include <project_vertex>
  vMat = int(aMat + 0.5); vInner = 0.0; if (vMat >= ${INNER}) { vMat -= ${INNER}; vInner = 1.0; } vCarUv = uv; vCarSide = position.x; vCarP = position;
  ${look ? 'vPaint = uPaint; vLampA = uLampA; vLampB = uLampB; vCarX = vec4(0.0); vScreen = vec2(0.0);\n#ifdef CAR_ROOM\nvCarX.w = CAR_ROOM;\n#endif' : `{ int ci = int(getIndirectIndex(gl_DrawID)); vec4 pt = texelFetch(uCarDamage, ivec2(ci, 4), 0);
  vPaint = pt.rgb; vLampA = texelFetch(uCarDamage, ivec2(ci, 5), 0); vec4 lb = texelFetch(uCarDamage, ivec2(ci, 6), 0); vLampB = vec4(lb.xyz, pt.a); vec4 xt = texelFetch(uCarDamage, ivec2(ci, 7), 0); vCarX = vec4(lb.w, xt.xyz); vScreen = texelFetch(uCarDamage, ivec2(ci, 8), 0).zw;
  // maják IZS: bit 1 = levá půlka rampy (+x), bit 2 = pravá
  if (vMat == ${MAT.BEACON} && (position.x > 0.0 ? mod(xt.w, 2.0) > 0.5 : xt.w > 1.5)) vMat = ${MAT.BEACON_ON}; }`}
  { vec4 cw = vec4(transformed, 1.0), cd = vec4(0.0, 0.0, 1.0, 0.0);
  #ifdef USE_BATCHING
    cw = batchingMatrix * cw; cd = batchingMatrix * cd;
  #endif
  vCarW = (modelMatrix * cw).xyz; vCarDir = normalize((modelMatrix * cd).xz + vec2(0.0, 1e-5)); }`);
  if (look) return;
  // kola: otočení a rejd z textury, střed kola z atributu
  sh.vertexShader = sh.vertexShader
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
objectNormal = carOct(normal.xy);
vec4 carSc;
if (aWheel.w > 0.0) { int wi = int(getIndirectIndex(gl_DrawID)); carSc = texelFetch(uCarDamage, ivec2(wi, 3), 0);
  // neřízená kola mají vlastní otočení (zablokovaná nebo prokluzující zadní náprava)
  if (aWheel.w < ${(1.5 / WHEEL_SCALE).toFixed(4)}) carSc.xy = texelFetch(uCarDamage, ivec2(wi, 8), 0).xy;
  objectNormal = carWheel(objectNormal, carSc); }`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
${collectorGLSL}
if (aWheel.w > ${(3.5 / WHEEL_SCALE).toFixed(4)}) {
  // dveře MHD: křídlo se nejdřív vysune z boku, pak odjede podél něj
  float open = texelFetch(uCarDamage, ivec2(int(getIndirectIndex(gl_DrawID)), 7), 0).w;
  transformed += aWheel.xyz * ${WHEEL_SCALE.toFixed(1)} * vec3(smoothstep(0.0, 0.25, open), 0.0, smoothstep(0.15, 1.0, open));
} else if (aWheel.w > 0.0) { vec3 hub = aWheel.xyz * ${WHEEL_SCALE.toFixed(1)}; transformed = hub + carWheel(transformed - hub, carSc); }`);
}
/** promáčklina nepohne vnitřkem: řidič by jinak držel ruce vedle posunutého volantu */
const CAR_RIGID = `(aMat >= ${INNER}.0)`;
const FRAGMENT_HEAD = `
flat varying int vMat; varying vec2 vCarUv; varying vec3 vCarW; varying vec3 vCarP; flat varying float vCarSide; flat varying vec3 vPaint; flat varying vec4 vLampA; flat varying vec4 vLampB; flat varying vec4 vCarX; flat varying vec2 vCarDir; flat varying float vInner; flat varying vec2 vScreen;
uniform sampler2D uGlyphs; uniform float uSnowTop;
${TABLES}
vec4 carA; vec2 carB; float carInside, carSnow = 0.0, carBump = 0.0, carMark = 0.0;`;

/** světlo oblohy, které jde okny dovnitř auta; v noci s mapou odlesků samo zhasne */
const CAR_DAYLIGHT = `
vec3 carDaylight() {
  #ifdef USE_ENVMAP
    vec3 zenith = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), sky = getIBLRadiance(zenith, zenith, 1.0);
    // okny jde i světlo odražené od domů a dlažby, modř oblohy proto ztratí většinu sytosti
    return mix(vec3(dot(sky, vec3(0.2126, 0.7152, 0.0722))) * vec3(1.05, 1.0, 0.93), sky, 0.25);
  #elif defined(USE_FOG)
    return fogColor * 0.7;
  #else
    return vec3(0.4);
  #endif
}`;

/** vnitřek metra: odráží se jen vůz (`carEnv`) a pouliční lampy do něj nesvítí, scéna metra má vlastní souřadnice */
const roomDefines = (cabin: number): Record<string, string> => (cabin ? { CAR_ROOM: cabin.toFixed(3), NIGHT_VARIANT: '' } : {});

/** síla denního světla odraženého v kabině vůči obloze */
const DAY_FILL = 2.6;

/** neprůhledná část vozu; `cabin` = síla světel uvnitř vozu metra (jen pro jeho vlastní scénu) */
export function carBodyMaterial(look: CarLook | null, damaged = false, cabin = 0): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.07, side: THREE.DoubleSide });
  m.name = 'car-ultra';
  if (cabin) m.defines = { ...m.defines, ...roomDefines(cabin) };
  if (damaged) m.defines = { ...m.defines, CAR_DAMAGE: '', CAR_INFO: '', CAR_RIGID };
  m.onBeforeCompile = (sh) => {
    vertexCode(sh, look);
    sh.fragmentShader = skipEnvSpecular(sh.fragmentShader)
      .replace('#include <common>', `#include <common>${FRAGMENT_HEAD}
float carNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f *= f * (3.0 - 2.0 * f);
  vec4 h = vec4(i.y * 37.0 + i.z * 101.0, (i.y + 1.0) * 37.0 + i.z * 101.0, i.y * 37.0 + (i.z + 1.0) * 101.0, (i.y + 1.0) * 37.0 + (i.z + 1.0) * 101.0);
  vec4 a = fract(sin(h + i.x * 12.9898) * 43758.5453), b = fract(sin(h + (i.x + 1.0) * 12.9898) * 43758.5453), m = mix(a, b, f.x);
  return mix(mix(m.x, m.y, f.y), mix(m.z, m.w, f.y), f.z) - 0.5;
}
/** šev: dvě řady stehů podél x (m) ve vzdálenosti y od spáry; r = nit, g = spára */
vec2 carSeam(vec2 p) {
  float aa = fwidth(p.y) + 1e-5, row = abs(abs(p.y) - 0.0045), step1 = fract(p.x / 0.007 + p.y * 40.0), far = smoothstep(0.0015, 0.004, aa);
  float thread = (1.0 - smoothstep(0.0007, 0.0007 + aa, row)) * mix(smoothstep(0.0, 0.12, step1) * (1.0 - smoothstep(0.62, 0.74, step1)), 0.6, clamp(fwidth(p.x) * 200.0, 0.0, 1.0));
  return vec2(thread, 1.0 - smoothstep(0.0006, 0.0006 + aa, abs(p.y))) * (1.0 - far);
}
float carDigit(vec2 g, float c, vec2 dx, vec2 dy) {
  if (g.x < 0.0 || g.x > 1.0 || g.y < 0.0 || g.y > 1.0) return 0.0;
  return textureGrad(uGlyphs, vec2((c + g.x) / ${GLYPHS.length}.0, g.y), dx, dy).r;
}
/** přístroje: rychlost číslem, oblouk otáček a výkonu, kontrolky blinkrů; p = 0–1, šířka : výška 3 : 1 */
vec3 carGauge(vec2 p) {
  vec2 q = (p - 0.5) * vec2(3.0, 1.0), dx = dFdx(p), dy = dFdy(p);
  float speed = floor(vCarX.y + 0.5), aa = fwidth(q.y) * 1.2;
  vec3 col = vec3(0.004, 0.006, 0.01) + vec3(0.0, 0.012, 0.03) * smoothstep(0.9, 0.0, abs(q.x));
  // otáčky podle převodu, který by automat zařadil: volnoběh, mezi řazeními stoupají s rychlostí
  float gear = vCarX.y < 18.0 ? 18.0 : vCarX.y < 36.0 ? 36.0 : vCarX.y < 56.0 ? 56.0 : vCarX.y < 80.0 ? 80.0 : vCarX.y < 110.0 ? 110.0 : 210.0, revs = max(0.13, 0.48 * vCarX.y / gear);
  // tramvaj má jen rychloměr do 80 km/h, otáčky by u elektrického pohonu nedávaly smysl
  bool tram = vCarX.w > 0.0;
  for (int i = 0; i < 2; i++) {
    if (tram && i == 1) break;
    vec2 o = q - vec2(i == 0 ? -0.92 : 0.92, -0.04);
    float r = length(o), a = atan(o.x, o.y) / 2.3, v = i == 0 ? vCarX.y / (tram ? 80.0 : 210.0) : revs;
    float ring = 1.0 - smoothstep(0.018, 0.018 + aa, abs(r - 0.36));
    float on = step(abs(a), 1.0), lit = step(a, v * 2.0 - 1.0);
    col += ring * on * mix(vec3(0.05, 0.06, 0.07), i == 0 ? vec3(0.25, 0.6, 1.0) : vec3(0.9, 0.93, 1.0), lit);
    float tick = 1.0 - smoothstep(0.012, 0.012 + aa * 1.5, abs(fract(a * 5.0 + 0.5) - 0.5) * r * 0.46);
    col += tick * on * step(0.27, r) * step(r, 0.33) * vec3(0.5, 0.55, 0.6);
  }
  float ink = 0.0;
  for (int i = 0; i < 3; i++) {
    float unit = pow(10.0, float(2 - i)), c = mod(floor(speed / unit), 10.0);
    if (i < 2 && speed < unit) continue;
    vec2 g = vec2((q.x + 0.33 - float(i) * 0.22) / 0.21, (q.y + 0.17) / 0.42);
    ink = max(ink, carDigit(g, c, dx * vec2(1.1, 2.4), dy * vec2(1.1, 2.4)));
  }
  col += ink * vec3(0.95, 0.97, 1.0);
  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? -1.0 : 1.0, on = i == 0 ? vLampB.x : vLampB.y;
    vec2 o = vec2((q.x - s * 0.48) * s, q.y - 0.36);
    col += vec3(0.05, 1.0, 0.25) * on * step(0.0, o.x + 0.05) * (1.0 - smoothstep(0.0, aa, abs(o.y) + o.x * 0.9 - 0.05));
  }
  return col;
}
/** střední displej: schematická mapa s trasou a lišta */
vec3 carScreen(vec2 p) {
  vec2 q = vec2(p.x * 1.72, p.y);
  float aa = fwidth(q.y) * 1.3;
  if (p.x < 0.12) {
    float dotRow = abs(fract(p.y * 5.0) - 0.5) * 0.2;
    return vec3(0.012, 0.016, 0.022) + vec3(0.35, 0.4, 0.46) * (1.0 - smoothstep(0.035, 0.035 + aa, length(vec2(q.x - 0.103, dotRow))));
  }
  vec2 m = mat2(0.94, 0.34, -0.34, 0.94) * q * 3.2 + vec2(vCarW.x + vCarW.z, vCarW.x - vCarW.z) * 0.004, id = floor(m), f = fract(m);
  float block = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453), road = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
  vec3 col = mix(vec3(0.03, 0.036, 0.045), block > 0.82 ? vec3(0.02, 0.07, 0.035) : vec3(0.05, 0.056, 0.066), smoothstep(0.05, 0.05 + aa * 3.0, road));
  float route = abs(q.x - 0.98 - 0.12 * smoothstep(0.45, 0.7, q.y) );
  col = mix(col, vec3(0.08, 0.38, 1.0), (1.0 - smoothstep(0.018, 0.018 + aa, route)) * step(0.3, q.y));
  float me = length(q - vec2(0.98, 0.3));
  return mix(col, vec3(0.9, 0.95, 1.0), 1.0 - smoothstep(0.03, 0.03 + aa, me));
}
float plateInk(vec2 p, float seed) {
  // 1AQ 2345: číslice, kraj, neexistující písmeno a čtyři číslice
  float x = (p.x - 0.135) / 0.835 * 7.35, i = floor(x), f = fract(x);
  if (x < 0.0) return 0.0;
  if (x > 3.35) { x -= 0.35; i = floor(x); f = fract(x); } else if (i > 2.0) return 0.0;
  if (i > 6.0) return 0.0;
  float r = fract(sin(seed * 91.7 + i * 17.3) * 4375.85), c = i < 0.5 ? 1.0 + floor(r * 9.0) : i < 1.5 ? 10.0 : i < 2.5 ? 11.0 + step(0.5, r) : floor(r * 10.0);
  vec2 g = vec2((f - 0.5) * 1.12 + 0.5, (p.y - 0.5) / 0.74 + 0.5);
  if (g.x < 0.0 || g.x > 1.0 || g.y < 0.0 || g.y > 1.0) return 0.0;
  return textureGrad(uGlyphs, vec2((c + g.x) / ${GLYPHS.length}.0, g.y), dFdx(p) * vec2(0.8, 1.35), dFdy(p) * vec2(0.8, 1.35)).r;
}`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${CAR_ENV}${CAR_DAYLIGHT}`)
      .replace('#include <color_fragment>', `
  carA = CAR_A[vMat]; carB = CAR_B[vMat]; carInside = gl_FrontFacing ? 0.0 : 1.0;
  float room = max(vInner, vMat == ${MAT.MIRROR} ? 1.0 : vMat == ${MAT.PAINT} ? carInside : 0.0);
  if (vMat == ${MAT.PAINT}) carA.rgb = vPaint;
  else if (vMat == ${MAT.SEAM}) {
    // Spára je široká 6 až 9 mm. Jakmile je užší než bod obrazu, trefí ji jen některé vzorky MSAA a rozpadla by se na
    // blikající čárky, proto podle velikosti bodu na karoserii přechází do laku nebo do pruhu pod ní (číslo v uv.x).
    float k = smoothstep(${SEAM_FADE[0]}, ${SEAM_FADE[1]}, length(fwidth(vCarP)));
    int under = int(vCarUv.x + 0.5);
    carA = mix(carA, under == ${MAT.PAINT} ? vec4(vPaint, CAR_A[${MAT.PAINT}].w) : CAR_A[under], k); carB = mix(carB, CAR_B[under], k);
  }
  else if (vMat == ${MAT.GRILLE}) {
    float s = abs(fract(vCarUv.y * 42.0) - 0.5) * 2.0, k = clamp(fwidth(vCarUv.y) * 60.0, 0.0, 1.0);
    carA.rgb *= mix(smoothstep(0.35, 0.6, s) * 3.0, 1.2, k);
  } else if (vMat == ${MAT.HOUSING}) carA.rgb *= 0.6 + 0.8 * smoothstep(0.3, 0.7, abs(fract(vCarUv.x * 34.0) - 0.5) * 2.0);
  else if (vMat >= ${MAT.TAIL} && vMat <= ${MAT.REVERSE}) {
    vec2 g = abs(fract(vec2(vCarUv.x + vCarUv.y, vCarUv.x - vCarUv.y) * 62.0) - 0.5) * 2.0;
    carA.rgb *= mix(0.55 + 0.9 * g.x * g.y + 0.25 * smoothstep(0.86, 0.96, max(g.x, g.y)), 0.95, clamp(fwidth(vCarUv.y) * 90.0, 0.0, 1.0));
  } else if (vMat == ${MAT.PLATE}) {
    vec2 e = min(vCarUv, 1.0 - vCarUv) * vec2(0.52, 0.11);
    float edge = min(e.x, e.y);
    carA.rgb = mix(carA.rgb, vec3(0.012), max(plateInk(vCarUv, vLampB.w), smoothstep(0.0045, 0.0035, edge) * smoothstep(0.0015, 0.0025, edge)));
    if (vCarUv.x < 0.085 && edge > 0.004) carA.rgb = mix(vec3(0.006, 0.03, 0.25), vec3(0.8, 0.6, 0.05), smoothstep(0.0125, 0.0115, length((vCarUv - vec2(0.046, 0.62)) * vec2(0.52, 0.11))) * smoothstep(0.0085, 0.0095, length((vCarUv - vec2(0.046, 0.62)) * vec2(0.52, 0.11))));
  }
  else if (vMat == ${MAT.NAV}) carA.rgb = vCarSide > 0.0 ? vec3(0.4, 0.01, 0.01) : vec3(0.01, 0.3, 0.08); // poziční světla lodi
  else if (vMat == ${MAT.BACKLIT}) {
    // tlačítko s prosvětlenou čárkou
    vec2 e = abs(vCarUv - 0.5), aa = fwidth(vCarUv);
    carMark = (1.0 - smoothstep(0.26 - aa.x, 0.26 + aa.x, e.x)) * (1.0 - smoothstep(0.1 - aa.y, 0.1 + aa.y, e.y));
    carA.rgb = mix(carA.rgb, vec3(0.42), carMark);
  }
  else if (vInner > 0.5 && (vMat == ${MAT.TRIM_SOFT} || vMat == ${MAT.TRIM_DARK} || vMat >= ${MAT.DASH})) {
    // vnitřek auta: jemně zrnitý plast, měkčená deska a kůže s vráskami a švy; z dálky struktura splyne
    float size = vMat >= ${MAT.LEATHER} ? 420.0 : vMat == ${MAT.DASH} ? 560.0 : 800.0, px = length(fwidth(vCarP));
    float seen = 1.0 - smoothstep(0.35, 1.1, px * size);
    if (seen > 0.0) {
      float grain = carNoise(vCarP * size);
      if (vMat >= ${MAT.LEATHER}) grain = 0.5 - 2.2 * abs(grain) + 0.6 * carNoise(vCarP * 130.0);
      carA.rgb *= 1.0 + 0.45 * seen * grain;
      carBump = grain * seen * (vMat >= ${MAT.LEATHER} ? 0.00035 : vMat == ${MAT.DASH} ? 0.0003 : 0.00016);
    }
    if (vMat == ${MAT.DASH} || vMat == ${MAT.WHEEL_WRAP}) {
      // šev desky u hrany nad přístroji, na věnci volantu šev po vnitřní straně
      vec2 seam = carSeam(vMat == ${MAT.DASH} ? vCarUv : vec2(vCarUv.x * 1.14, (vCarUv.y - 0.6) * 0.097));
      carA.rgb = mix(carA.rgb * (1.0 - 0.75 * seam.y), vec3(0.27, 0.265, 0.25), seam.x); carA.w = mix(carA.w, 0.85, seam.x);
    }
  }
  else if (vMat == ${MAT.TRIM_SOFT} || vMat == ${MAT.TRIM_DARK}) {
    // zrno měkčeného plastu
    float near = 1.0 - smoothstep(0.3, 1.0, length(fwidth(vCarP)) * 500.0);
    carA.rgb *= 1.0 + 0.5 * near * (carHash(floor(vCarP.xy * 500.0) + floor(vCarP.z * 500.0)) - 0.5);
  } else if (vMat == ${MAT.SEAT}) {
    float near = 1.0 - smoothstep(0.3, 1.0, length(fwidth(vCarP)) * 260.0);
    vec3 w = abs(fract(vCarP * 260.0) - 0.5) * 2.0;
    carA.rgb *= 1.0 + 0.7 * near * (w.x * w.y + w.z * w.x - 0.5);
  } else if (vMat == ${MAT.SEAT_RED} || vMat == ${MAT.SEAT_BLUE}) {
    // potah MHD: vlas látky a pravidelný drobný vzor (světlé kosočtverce a tečky mezi nimi) bez motivů dopravce; z dálky splyne
    // promítnutí podle směru plochy: opěradla lavic podél boku by jinak měla vzor roztažený do pruhů
    vec3 face = abs(cross(dFdx(vCarP), dFdy(vCarP)));
    vec2 q = face.x > max(face.y, face.z) ? vCarP.zy : vec2(vCarP.x, vCarP.z + vCarP.y); float px = length(fwidth(vCarP)) * 22.0;
    vec2 cell = q * 22.0, f = abs(fract(cell) - 0.5), g = abs(fract(cell + 0.5) - 0.5); float odd = mod(floor(cell.x) + floor(cell.y), 2.0);
    float rim = abs(f.x + f.y - 0.3), aa = 0.03 + px;
    float mark = max(1.0 - smoothstep(0.03, 0.03 + aa, rim), odd * (1.0 - smoothstep(0.1, 0.1 + aa, f.x + f.y))) * 0.55 + (1.0 - smoothstep(0.07, 0.07 + aa, g.x + g.y)) * 0.8;
    carA.rgb = mix(carA.rgb, vMat == ${MAT.SEAT_RED} ? vec3(0.42, 0.13, 0.09) : vec3(0.16, 0.25, 0.46), min(mark, 1.0) * (1.0 - smoothstep(0.2, 0.7, px)));
    vec2 w = abs(fract(q * 420.0) - 0.5) * 2.0;
    carA.rgb *= (1.0 + 0.6 * (w.x * w.y - 0.25) * (1.0 - smoothstep(0.3, 1.0, px * 19.0))) * (0.9 + 0.2 * carHash(floor(vCarP.xz * vec2(1.3, 1.2)) + 3.0));
  } else if (vMat == ${MAT.FLOOR}) {
    // protiskluzová podlaha s drtí; prošlapaná v uličce, u krajů špinavější, s černými šmouhami od bot
    float px = length(fwidth(vCarP.xz)), chip = carHash(floor(vCarP.xz * 210.0));
    vec2 g = vCarP.xz * vec2(1.7, 1.1), gi = floor(g), gf = smoothstep(0.0, 1.0, fract(g));
    float blot = mix(mix(carHash(gi), carHash(gi + vec2(1.0, 0.0)), gf.x), mix(carHash(gi + vec2(0.0, 1.0)), carHash(gi + 1.0), gf.x), gf.y);
    float aisle = 1.0 - smoothstep(0.2, 0.62, abs(vCarP.x));
    carA.rgb *= 0.72 + 0.5 * blot + 0.35 * aisle;
    carA.rgb += (chip > 0.93 ? 0.16 : chip < 0.05 ? -0.03 : 0.0) * (1.0 - smoothstep(0.35, 1.1, px * 210.0));
    // šmouhy různé délky, směru a síly; dvě natočené mřížky různé velikosti, většina polí je prázdná
    float scuff = 0.0;
    for (int k = 0; k < 2; k++) {
      float kf = float(k), ca = cos(0.7 + kf * 1.9), sa = sin(0.7 + kf * 1.9);
      vec2 sg = mat2(ca, sa, -sa, ca) * vCarP.xz * (1.9 + kf * 1.3) + kf * 7.3, si = floor(sg);
      float r0 = carHash(si + 11.0), r1 = carHash(si + 37.0), r2 = carHash(si + 71.0), an = r1 * 6.283;
      vec2 so = fract(sg) - 0.5 - (vec2(r2, carHash(si + 5.0)) - 0.5) * 0.4; so = mat2(cos(an), sin(an), -sin(an), cos(an)) * so;
      float len = 0.06 + 0.2 * r2, wd = 0.012 + 0.03 * r1, blur = px * 3.0;
      scuff += step(0.62, r0) * (r0 - 0.5) * (1.0 - smoothstep(wd * 0.3, wd + blur, abs(so.x + (r1 - 0.5) * so.y * so.y * 2.0))) * (1.0 - smoothstep(len * 0.4, len, abs(so.y)));
    }
    carA.rgb *= 1.0 - 0.3 * scuff * (0.45 + 0.55 * aisle);
    carA.w = mix(0.82, 0.5, aisle * blot);
  } else if (vMat == ${MAT.SHUTTER}) {
    // lamely rolety
    float v = vCarP.y * 19.0, k = clamp(fwidth(v) * 1.5, 0.0, 1.0);
    carA.rgb *= mix(0.45 + 0.75 * smoothstep(0.0, 0.22, abs(fract(v) - 0.5)) * (0.75 + 0.5 * fract(v)), 0.95, k);
  } else if (vMat == ${MAT.ACCENT}) {
    carA = vec4(0.2, 0.205, 0.21, 0.34); carB = vec2(0.8, 0.0);
    // lišta uvnitř je z podélně broušeného kovu
    if (vInner > 0.5) carA.rgb *= 1.0 + 0.5 * carNoise(vec3(vCarP.x * 14.0, vCarP.yz * 1500.0)) * (1.0 - smoothstep(0.3, 1.2, fwidth(vCarP.y) * 1500.0));
  }
  if (carInside > 0.5) { carA = (vMat >= ${MAT.LAK_RED} && vMat < ${MAT.DASH}) || vCarX.w > 0.0 ? vec4(0.42, 0.42, 0.4, 0.8) : vMat == ${MAT.PAINT} ? vec4(0.17, 0.165, 0.155, 0.95) : vec4(0.02, 0.02, 0.022, 0.92); carB = vec2(0.0); } // sloupky a střecha zevnitř mají světlé čalounění
  if (vPaint.r < 0.0) {
    // vůz po požáru (BURNT_PAINT): plech bez laku do rzi a popela, saze kolem oken a dole, plasty a čalounění zuhelnatělé
    // zrno ve třech velikostech, každé v jinak natočené mřížce: jediná by z blízka vypadala jako dlaždičky
    const mat3 turn = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);
    vec3 r1 = turn * vCarP, r2 = turn * r1, r3 = turn * r2; float px = length(fwidth(vCarP));
    float big = carNoise(r2 * 2.3) + 0.5 * carNoise(r1 * 6.1 + 9.0);
    float fine = 0.75 * carNoise(r1 * 17.0 + big) * (1.0 - smoothstep(0.3, 1.0, px * 17.0)) + 0.5 * carNoise(r2 * 41.0) * (1.0 - smoothstep(0.3, 1.0, px * 41.0)) + 0.35 * carNoise(r3 * 97.0) * (1.0 - smoothstep(0.3, 1.0, px * 97.0));
    bool sheet = vMat == ${MAT.PAINT} || vMat == ${MAT.CHROME} || vMat == ${MAT.RIM} || vMat == ${MAT.DISC} || vMat == ${MAT.STEEL} || vMat == ${MAT.ACCENT};
    vec3 rust = mix(vec3(0.085, 0.036, 0.018), vec3(0.19, 0.082, 0.038), clamp(0.5 + fine + big, 0.0, 1.0));
    vec3 ash = vec3(0.2, 0.19, 0.175) * (0.85 + 0.6 * fine);
    carA.rgb = sheet ? mix(rust, ash, smoothstep(-0.05, 0.35, big + 0.4 * fine)) : vec3(0.016, 0.015, 0.014) * (1.0 + 1.6 * max(big + fine, 0.0));
    // hoří od motoru: vzadu a u prahů zůstává víc sazí než popela
    if (sheet) carA.rgb = mix(carA.rgb, vec3(0.013, 0.012, 0.011), clamp(0.42 - 1.1 * big - 0.16 * vCarP.z + 0.5 * smoothstep(0.5, 0.25, vCarP.y), 0.0, 0.94));
    if (carInside > 0.5) carA.rgb *= 0.45;
    carA.w = 0.94; carB = vec2(0.0);
  }
  diffuseColor.rgb = carA.rgb;
#include <color_fragment>`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = carA.w;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = carB.x;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  vec3 carSmooth = normal;
  if (vInner > 0.5) {
    // reliéf zrna a vrásek z rozdílů výšky mezi sousedními pixely; na hranici materiálů skok oříznout
    vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), rx = cross(py, normal), ry = cross(normal, px);
    float det = dot(px, rx), flat1 = abs(det), dx = clamp(dFdx(carBump), -0.0003, 0.0003), dy = clamp(dFdy(carBump), -0.0003, 0.0003);
    normal = normalize(flat1 * normal - sign(det) * (dx * rx + dy * ry));
  }
  // odstavené auto pod sněhem
  carSnow = uSnowTop * vCarX.x * (1.0 - carInside) * smoothstep(0.3, 0.62, dot(normal, viewMatrix[1].xyz));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.865, 0.91), carSnow); roughnessFactor = mix(roughnessFactor, 0.95, carSnow); metalnessFactor *= 1.0 - carSnow;
  if (vMat == ${MAT.PAINT}) {
    // kovové vločky v laku: jen zblízka, z dálky splynou
    vec3 cellP = floor(vCarP * 900.0);
    float seen = 1.0 - smoothstep(0.4, 1.2, length(fwidth(vCarP)) * 900.0);
    vec3 fl = vec3(carHash(cellP.xy + cellP.z), carHash(cellP.yz + cellP.x), carHash(cellP.zx + cellP.y)) - 0.5;
    normal = normalize(normal + fl * 0.16 * seen);
  }`)
      .replace('#include <clearcoat_normal_fragment_begin>', 'vec3 clearcoatNormal = carSmooth;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n  material.clearcoat = carB.y * (1.0 - carSnow);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    float left = step(0.0, vCarSide), blink = mix(vLampB.y, vLampB.x, left);
    vec3 glow = vMat == ${MAT.HEAD} ? vec3(1.0, 0.93, 0.8) * 7.0 * vLampA.x
      : vMat == ${MAT.DRL} ? vec3(0.95, 0.97, 1.0) * 2.6 * max(vLampB.z, vLampA.x)
      : vMat == ${MAT.TAIL} ? vec3(1.0, 0.03, 0.02) * (1.1 * vLampA.y + 1.4 * vLampA.z)
      : vMat == ${MAT.BRAKE} ? vec3(1.0, 0.035, 0.02) * (0.5 * vLampA.y + 4.0 * vLampA.z)
      : vMat == ${MAT.BLINK} ? vec3(1.0, 0.36, 0.02) * 4.5 * blink
      : vMat == ${MAT.REVERSE} ? vec3(1.0, 0.96, 0.9) * 2.5 * vLampA.w
      : vMat == ${MAT.BEACON_ON} ? vec3(0.01, 0.16, 2.4)
      : vMat == ${MAT.NAV} ? (vCarSide > 0.0 ? vec3(1.0, 0.03, 0.02) : vec3(0.02, 1.0, 0.22)) * 3.0 * vLampA.y
      : vMat == ${MAT.ROOF_SIGN} ? vec3(1.0, 0.7, 0.1) * 0.8 * vLampA.y
      : vMat == ${MAT.GAUGE} ? carGauge(vCarUv) * vCarX.z * mix(0.9, 0.45, vLampA.x) : vMat == ${MAT.SCREEN} ? carScreen(vCarUv) * vCarX.z * mix(1.1, 0.5, vLampA.x)
      : vMat == ${MAT.BACKLIT} ? vec3(1.0, 0.86, 0.68) * 0.3 * carMark * vCarX.z * vLampA.x : vec3(0.0);
    #ifdef CAR_DAMAGE
      glow *= 1.0 - step(0.5, vCarLampBroken);
    #endif
    totalEmissiveRadiance += glow * (1.0 - carInside);
    // rozsvícený vnitřek vozu MHD
    if (vCarX.w > 0.0 && (carInside > 0.5 || (vMat >= ${MAT.WALL} && vMat <= ${MAT.SEAT_BLUE}) || vMat == ${MAT.LINER} || vMat == ${MAT.SEAT}))
      totalEmissiveRadiance += (vMat == ${MAT.CABIN_LIGHT} ? vec3(3.4, 3.1, 2.6) : diffuseColor.rgb * vec3(0.95, 0.84, 0.68)) * vCarX.w;
    // tmavý pult řidiče: bez lesku od stropu by v noci splynul do černé plochy
    else if (vCarX.w > 0.0 && (vMat == ${MAT.TRIM_DARK} || vMat == ${MAT.TRIM_SOFT})) totalEmissiveRadiance += (diffuseColor.rgb + 0.02) * vec3(0.95, 0.84, 0.68) * vCarX.w;
  }`)
      .replace('#include <opaque_fragment>', `
  if (room > 0.5) {
    // Uvnitř auta: pouliční lampa svítí jen okny, denní světlo se odráží od čalounění a v lesku se zrcadlí kabina.
    // Ulici za zády ukazuje jen zrcátko, přístroje a displej ji nesmí přesvítit.
    #ifndef CAR_ROOM
      ${nightOnly(`outgoingLight -= diffuseColor.rgb * vLampL * (carB.x > 0.5 ? 1.0 : 0.72);`)}
    #endif
    vec3 V = normalize(vViewPosition), N = carInside > 0.5 && vInner < 0.5 ? carSmooth : normal, day = carDaylight();
    float up = inverseTransformDirection(N, viewMatrix).y;
    if (vMat == ${MAT.MIRROR}) {
      // noční zrcátko se stmívá: světlomety za autem ani okna domů řidiče neoslní
      vec3 bent = N, own = vec3(0.0); float mine = 0.0, outer = 1.0 - vInner;
      if (outer > 0.5) {
        // vnější zrcátko je vypouklé: ukáže vozovku, domy i oblohu najednou, rovné by vyplnil kus jediné osluněné zdi
        // horní a dolní hrana skla míří svisle, součin je tam nulový a normalize by dal NaN
        vec3 rise = viewMatrix[1].xyz, wide = cross(rise, N); wide /= max(length(wide), 1e-3);
        float turn = -sign(dot(dFdx(vViewPosition), wide) * dFdx(vCarUv.x) + dot(dFdy(vViewPosition), wide) * dFdy(vCarUv.x));
        bent = normalize(N + wide * (vCarUv.x - 0.5) * turn * 0.17 + rise * (vCarUv.y - 0.5) * 0.11);
        // na straně k autu je v něm vlastní bok: dole lak, nad pasem tmavá okna
        vec3 d = inverseTransformDirection(reflect(-V, bent), viewMatrix);
        float inward = -dot(d.xz, vec2(vCarDir.y, -vCarDir.x)) * sign(vCarP.x), hit = vCarP.y + d.y * 0.12 / max(inward, 0.03);
        mine = smoothstep(0.03, 0.05, inward) * (1.0 - smoothstep(0.4, 0.44, hit - vCarP.y));
        own = mix(max(vPaint, vec3(0.0)) * 1.1 + 0.02, vec3(0.06), smoothstep(-0.14, -0.11, hit - vCarP.y)) * day;
      }
      vec3 seen = mix(carEnv(vCarW, V, bent, 0.0) * mix(0.8, 0.55, outer), own, mine);
      float bright = dot(seen, vec3(0.2126, 0.7152, 0.0722)), most = dot(day, vec3(mix(0.5, 0.3, outer))) + 0.0005;
      ${nightOnly('most *= mix(1.0, 0.15, min(uLampK.x, 1.0));')}
      outgoingLight = diffuseColor.rgb * seen * (most / max(most, bright));
    }
    else {
      outgoingLight += (diffuseColor.rgb + 0.012) * day * (${DAY_FILL.toFixed(2)} * (0.62 + 0.38 * up));
      float back = inverseTransformDirection(reflect(-V, N), viewMatrix).y;
      vec3 f0 = mix(vec3(0.04), diffuseColor.rgb, carB.x);
      if (vMat != ${MAT.GAUGE} && vMat != ${MAT.SCREEN}) outgoingLight += (f0 + carB.y * 0.04) * day * mix(0.15, 0.9, smoothstep(-0.2, 0.7, back)) * (1.0 - 0.6 * carA.w);
      #ifndef CAR_ROOM
        // displeje v noci slabě osvítí desku a volant; na lesklých lištách se zrcadlí
        if (vScreen.x * vCarX.z * vLampA.x > 0.0 && vMat != ${MAT.GAUGE} && vMat != ${MAT.SCREEN}) {
          vec3 toward = vec3(${SCREEN_X.toFixed(2)}, vScreen) - vCarP; float far = length(toward) + 1e-3; toward /= far;
          vec3 L = vec3(toward.x * vCarDir.y + toward.z * vCarDir.x, toward.y, toward.z * vCarDir.y - toward.x * vCarDir.x), Nw = inverseTransformDirection(N, viewMatrix);
          float shine = max(dot(Nw, L) * 0.7 + 0.3, 0.0) * (0.35 + 0.65 * max(toward.z, 0.0)) / ${screenFalloff('far')};
          vec3 lit = (diffuseColor.rgb + f0 * 0.25 * (1.0 - carA.w)) * ${SCREEN_TINT} * ${SCREEN_GLOW.toFixed(1)} * shine * vCarX.z * vLampA.x;
          // tmavá deska beze změny, bílý laminát člunu nebo světlá výplň nesmí řidiče oslnit
          outgoingLight += lit / (1.0 + 2.5 * max(max(lit.r, max(lit.g, lit.b)) - 0.3, 0.0));
        }
      #endif
    }
  } else if (carInside < 0.5) {
    vec3 bare = outgoingLight;
    vec3 V = normalize(vViewPosition);
    float nv = saturate(dot(carSmooth, V)), rough = carA.w, up = smoothstep(-0.9, 0.2, inverseTransformDirection(carSmooth, viewMatrix).y);
    vec3 f0 = mix(vec3(0.04), diffuseColor.rgb, carB.x);
    vec3 F = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(1.0 - nv, 5.0);
    vec3 env = carEnv(vCarW, V, carSmooth, 0.0), soft = rough < 0.16 ? env : carEnv(vCarW, V, carSmooth, rough);
    outgoingLight += F * soft * (1.0 - 0.6 * rough) * mix(0.4, 1.0, up);
    float Fc = carB.y * (0.1 + 0.9 * pow(1.0 - nv, 4.0));
    outgoingLight = mix(outgoingLight, env * mix(0.5, 1.0, up), Fc);
    outgoingLight = mix(outgoingLight, bare, carSnow);
  }
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `car-ultra-body${look ? '' : '|dávka'}`;
  if (!cabin) applyLampLight(m, 'object');
  return m;
}

/** skla a kryty světel: průhledný tón a přes něj odraz; barva je už násobená alfou */
export function carGlassUltra(look: CarLook | null, damaged = false, cabin = 0): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.06 });
  m.name = 'car-ultra-glass';
  if (cabin) m.defines = { ...m.defines, ...roomDefines(cabin) };
  if (damaged) m.defines = { ...m.defines, CAR_DAMAGE: '', CAR_INFO: '', CAR_RIGID };
  m.onBeforeCompile = (sh) => {
    vertexCode(sh, look);
    sh.fragmentShader = skipEnvSpecular(sh.fragmentShader)
      .replace('#include <common>', `#include <common>${FRAGMENT_HEAD}`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${CAR_ENV}`)
      .replace('#include <color_fragment>', `
  // průhledné oboustranné sklo kreslí three.js nadvakrát; v průchodu rubem je otočené i gl_FrontFacing
#ifdef FLIP_SIDED
  carInside = 1.0;
#else
  carInside = gl_FrontFacing ? 0.0 : 1.0;
#endif
  diffuseColor = vec4(0.004, 0.006, 0.006, vMat == ${MAT.GLASS_DARK} ? 0.86 : vMat == ${MAT.COVER} ? 0.05 : 0.34);
  if (carInside > 0.5) diffuseColor.a *= 0.4;
#include <color_fragment>`)
      .replace('#include <opaque_fragment>', `
  {
    vec3 V = normalize(vViewPosition);
    float fr = 0.12 + 0.88 * pow(1.0 - saturate(dot(normal, V)), 4.0);
    if (carInside > 0.5) fr *= 0.25;
    // zevnitř se ve skle zrcadlí kabina, ne ulice za zády: v rozsvíceném voze stropní světla a světlé stěny
    vec3 back = inverseTransformDirection(reflect(-V, normal), viewMatrix);
    vec3 seen = carInside > 0.5 ? vec3(1.0, 0.92, 0.78) * vCarX.w * (0.12 + 0.5 * smoothstep(0.15, 0.6, back.y)) : carEnv(vCarW, V, normal, 0.0);
    outgoingLight = outgoingLight * diffuseColor.a + reflectedLight.directSpecular * (1.0 - carInside) + seen * fr;
    diffuseColor.a = clamp(diffuseColor.a + fr, 0.0, 1.0);
    carSnow = uSnowTop * vCarX.x * (1.0 - carInside) * smoothstep(0.3, 0.62, dot(normal, viewMatrix[1].xyz));
    if (carSnow > 0.0) { vec4 s = vec4(vec3(0.84, 0.865, 0.91) * (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) / max(diffuseColor.rgb, 1e-4), 1.0); outgoingLight = mix(outgoingLight, s.rgb, carSnow); diffuseColor.a = mix(diffuseColor.a, 1.0, carSnow); }
  }
#include <opaque_fragment>`)
      .replace('#include <premultiplied_alpha_fragment>', '');
  };
  m.customProgramCacheKey = () => `car-ultra-glass${look ? '' : '|dávka'}`;
  if (!cabin) applyLampLight(m, 'object');
  return m;
}
