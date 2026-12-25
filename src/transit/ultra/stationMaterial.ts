// Povrchy stanice metra v Ultra: světlo pásových svítidel i odraz haly v leštěné dlažbě se počítají přímo ve shaderu
// z rozměrů haly, takže stanice nepotřebuje světla, stínovou mapu ani mapu odlesků (docs/ULTRA.md).
import * as THREE from 'three';
import type { HallType } from '../metroHalls';

/** společné rozměry (m): hrana nástupiště od osy koleje, výška nad ložem, portál tunelu a čelní stěna se schody */
export const HALL = { edge: 1.52, floor: 0.66, near: -15, far: 50, lamp: 0.24 } as const;

/** Příčný řez jednoho typu haly. Kolej jízdy je v x = 0, druhá kolej, pokud je, na straně nástupiště. */
export interface HallSpec {
  id: string; type: HallType;
  /** boční stěny a kolejové osy */
  x0: number; x1: number; tracks: readonly number[];
  platforms: readonly (readonly [number, number])[];
  /** rovina stropu pro odrazy; `flat` = rovný podhled se zastíněným koutem */
  ceiling: number; flat: boolean;
  /** pásová svítidla rovnoběžná s kolejí; `up` = podíl světla do klenby */
  lights: readonly { x: number; y: number; up: number }[];
  /** řady sloupů nebo pilířů: polohy, poloviční rozměry, první, rozteč a kolik světla sousedních lodí propustí */
  rows: { x: readonly number[]; cx: number; cz: number; first: number; pitch: number; pass: number };
  /** nad touto výškou lodě odděluje průvlak */
  beam: number;
}

/** `side` = na které straně koleje jízdy nástupiště leží (u bočních je na obou) */
export function hallSpec(type: HallType, side: 1 | -1): HallSpec {
  const m = (v: number) => side * v, span = (a: number, b: number): [number, number] => [Math.min(m(a), m(b)), Math.max(m(a), m(b))];
  if (type === 'side') return {
    id: 'side', type, x0: -7.4, x1: 7.4, tracks: [0], platforms: [[-7.4, -HALL.edge], [HALL.edge, 7.4]], ceiling: 3.95, flat: true,
    lights: [-6.1, -2.05, 2.05, 6.1].map((x) => ({ x, y: 3.95, up: 0 })), rows: { x: [-4.4, 4.4], cx: 0.26, cz: 0.38, first: -12, pitch: 5, pass: 0.72 }, beam: 99,
  };
  const id = `${type}${side > 0 ? '+' : '-'}`;
  if (type === 'island') {
    const [x0, x1] = span(-2.3, 14.34);
    return { id, type, x0, x1, tracks: [0, m(12.04)], platforms: [span(HALL.edge, 10.52)], ceiling: 4.45, flat: true,
      lights: [2.7, 6.02, 9.34].map((x) => ({ x: m(x), y: 4.0, up: 0.25 })), rows: { x: [], cx: 0.3, cz: 0.3, first: 0, pitch: 5, pass: 1 }, beam: 99 };
  }
  const [x0, x1] = span(-2.3, 16.9), pillars = type === 'pillars';
  return { id, type, x0, x1, tracks: [0, m(14.6)], platforms: [span(HALL.edge, 13.08)], ceiling: 5, flat: false,
    lights: ([[3.82, 3.2], [4.78, 3.5], [9.82, 3.5], [10.78, 3.2]] as const).map(([x, y]) => ({ x: m(x), y, up: 0.8 })),
    rows: { x: [m(4.3), m(10.3)], cx: pillars ? 0.35 : 0.3, cz: pillars ? 2.2 : 0.42, first: pillars ? -11.5 : -12, pitch: pillars ? 7 : 5, pass: pillars ? 0.25 : 0.7 }, beam: 2.95 };
}

/** druh povrchu v `aSurf.x` */
export const SURFACE = { plain: 0, floor: 1, ceramic: 2, lamella: 3, stone: 4, concrete: 5, vault: 6 } as const;

/** nejvýš tolik lidí na nástupišti má kontaktní stín */
export const MAX_FOLK = 24;

export interface StationUniforms { uLine: { value: THREE.Color }; uFolk: { value: THREE.Vector2[] }; uSeed: { value: number }; uTile: { value: THREE.Color }; uStone: { value: THREE.Color } }

const f = (v: number) => v.toFixed(3);
const common = (h: HallSpec) => { const { rows } = h; return `
varying vec3 vP; varying vec3 vN; varying vec3 vEye; varying vec4 vS;
uniform vec3 uLine; uniform vec3 uTile; uniform vec3 uStone; uniform vec2 uFolk[${MAX_FOLK}]; uniform float uSeed;
float hash2(vec2 p) { return fract(sin(dot(p + uSeed, vec2(127.1, 311.7))) * 43758.5453); }
float noise3(vec3 p) {
  vec3 i = floor(p), q = fract(p); q = q * q * (3.0 - 2.0 * q);
  vec4 h = vec4(0.0, 1.0, 57.0, 58.0) + dot(i, vec3(1.0, 57.0, 113.0));
  vec4 a = fract(sin(h) * 43758.5453), b = fract(sin(h + 113.0) * 43758.5453), z = mix(a, b, q.z);
  vec2 y = mix(z.xy, z.zw, q.y); return mix(y.x, y.y, q.x);
}
// spára šířky w kolem celých násobků; z dálky ji vyhladí velikost pixelu
float joint(float v, float w) { float d = abs(fract(v + 0.5) - 0.5), a = fwidth(v); return (1.0 - smoothstep(w, w + a, d)) * min(1.0, w * 2.0 / max(a, 1e-4)); }
// vzdálenost ve směru z od nejbližšího sloupu řady
float columnZ(float z) { return abs(mod(z - ${f(rows.first)} + ${f(rows.pitch / 2)}, ${f(rows.pitch)}) - ${f(rows.pitch / 2)}); }
float columnGap(vec2 p) {
  float d = 9.0, z = max(columnZ(p.y) - ${f(rows.cz)}, 0.0);
  ${rows.x.map((x) => `d = min(d, length(vec2(max(abs(p.x - ${f(x)}) - ${f(rows.cx)}, 0.0), z)));`).join('\n  ')}
  return d;
}
// vzdálenost od nejbližší osy koleje
float trackGap(float x) { return ${h.tracks.map((x) => `abs(x - ${f(x)})`).reduce((a, b) => `min(${a}, ${b})`)}; }
// jeden pás: v příčném řezu slábne s první mocninou vzdálenosti, u konců haly ubývá
float strip(vec3 p, vec3 n, vec2 at, float up) {
  vec2 l = at - p.xy; float r = max(length(l), 0.12); l /= r;
  float run = 0.5 * ((${f(HALL.far)} - p.z) / length(vec2(${f(HALL.far)} - p.z, r)) + (p.z - ${f(HALL.near)}) / length(vec2(p.z - ${f(HALL.near)}, r)));
  float through = 1.0, wall = p.y > ${f(h.beam)} ? 0.0 : ${f(rows.pass)};
  ${rows.x.map((x) => `if ((p.x - ${f(x)}) * (at.x - ${f(x)}) < 0.0) through *= wall;`).join('\n  ')}
  return (max(l.y, 0.0) + up * (max(-l.y, 0.0) + 0.25)) * (max(dot(n.xy, l), 0.0) * 0.8 + abs(n.z) * 0.42) * clamp(run, 0.0, 1.0) * through / (r + 0.25);
}
float strips(vec3 p, vec3 n) { return ${h.lights.map((l) => `strip(p, n, vec2(${f(l.x)}, ${f(l.y - 0.02)}), ${f(l.up)})`).join(' + ')}; }
// svítidlo v odrazu leží ve své výšce, proto se s odrazem posouvá správně
float glint(vec3 p, vec3 r, vec2 at, float far, float rough) {
  float t = (at.y - p.y) / max(r.y, 1e-3); if (t > far) return 0.0;
  float z = p.z + r.z * t; if (z < ${f(HALL.near)} || z > ${f(HALL.far)}) return 0.0;
  float blur = 0.012 + rough * t * 0.55, w = ${f(HALL.lamp / 2)};
  return smoothstep(w + blur, max(0.0, w - blur), abs(p.x + r.x * t - at.x)) * w / max(w, blur * 0.8);
}
// co vidí odražený paprsek: strop s pásy, stěny, podlaha a řady sloupů
vec3 hall(vec3 p, vec3 r, float rough) {
  float tx = ((r.x > 0.0 ? ${f(h.x1)} : ${f(h.x0)}) - p.x) / (abs(r.x) < 1e-3 ? 1e-3 : r.x);
  float ty = ((r.y > 0.0 ? ${f(h.ceiling)} : ${f(HALL.floor)}) - p.y) / (abs(r.y) < 1e-3 ? 1e-3 : r.y);
  float tz = ((r.z > 0.0 ? ${f(HALL.far)} : ${f(HALL.near)}) - p.z) / (abs(r.z) < 1e-3 ? 1e-3 : r.z);
  tx = max(tx, 0.0); ty = max(ty, 0.0); tz = max(tz, 0.0);
  float t = min(tx, min(ty, tz)); vec3 h = p + r * t, c = vec3(0.3, 0.285, 0.26);
  if (t == ty) {
    if (r.y > 0.0) { float blur = 0.012 + rough * t * 0.55; c = ${h.type === 'side' ? `mix(vec3(0.17), vec3(0.03), smoothstep(${f(HALL.edge)} + blur, ${f(HALL.edge)} - blur, trackGap(h.x)))` : 'vec3(0.26, 0.25, 0.235)'}; }
    else c = trackGap(h.x) < ${f(HALL.edge)} ? vec3(0.03) : vec3(0.2, 0.19, 0.18);
  } else if (t == tx) c = uTile * 0.62 * (0.55 + 0.45 * smoothstep(0.6, 3.6, h.y));
  if (r.y > 0.0) c += vec3(1.0, 0.95, 0.87) * 3.4 * (${h.lights.map((l) => `glint(p, r, vec2(${f(l.x)}, ${f(l.y)}), t + 0.01, rough)`).join(' + ')});
  ${rows.x.map((x) => `{ float tc = (${f(x)} - p.x) / (abs(r.x) < 1e-3 ? 1e-3 : r.x);
    if (tc > 0.02 && tc < t) { float blur = 0.02 + rough * tc * 0.5; c = mix(c, uStone * 0.4 + 0.07, p.y + r.y * tc > ${f(h.beam)} ? 1.0 : smoothstep(${f(rows.cz)} + blur, ${f(rows.cz)} - blur, columnZ(p.z + r.z * tc))); } }`).join('\n  ')}
  return c;
}`; };

const shade = (h: HallSpec) => `
  vec3 n = normalize(vN), base = diffuseColor.rgb * vColor.rgb; float rough = vS.y, kind = floor(vS.x + 0.5);
  vec3 view = normalize(vEye - vP);
  if (kind == 1.0) {
    // leštěná dlažba 60 × 60 cm s kamennou drtí
    vec2 g = vec2(trackGap(vP.x) - ${f(HALL.edge)}, vP.z) / 0.6, id = floor(g);
    float far = smoothstep(14.0, 3.0, length(vEye - vP));
    float chip = noise3(vec3(vP.xz * 115.0, 1.0)), big = noise3(vec3(vP.xz * 46.0, 7.0));
    base *= 0.93 + 0.14 * hash2(id);
    base *= 1.0 + far * (0.3 * smoothstep(0.66, 0.82, chip) - 0.3 * smoothstep(0.7, 0.86, big) + 0.2 * smoothstep(0.28, 0.14, big));
    float j = max(joint(g.x, 0.0035), joint(g.y, 0.0035));
    base *= 1.0 - 0.55 * j; rough = mix(rough + 0.05 * noise3(vP * 5.0), 0.8, j);
    n = normalize(n + vec3(hash2(id + 3.0) - 0.5, 0.0, hash2(id + 9.0) - 0.5) * 0.006);
  } else if (kind == 2.0) {
    // glazované obklady 60 × 120 cm, některé v barvě linky
    vec2 g = vec2(vP.z / 0.6, (vP.y - 0.9) / 1.04), id = floor(g), q = fract(g) - 0.5;
    base *= uTile; float pick = hash2(id), wave = 0.5 + 0.5 * sin(id.x * 0.21 + uSeed);
    base *= 0.94 + 0.1 * hash2(id + 17.0);
    if (pick < 0.05 + 0.2 * wave * wave) base = mix(base, uLine * (0.55 + 0.5 * hash2(id + 5.0)), 0.82);
    base *= 0.96 + 0.08 * noise3(vec3(vP.zy * 9.0, 2.0));
    float j = max(joint(g.x, 0.006), joint(g.y, 0.0035));
    vec2 bev = smoothstep(vec2(0.472, 0.484), vec2(0.5), abs(q)) * sign(q);
    n = normalize(n + vec3(0.0, bev.y, bev.x) * 0.35 + vec3(0.0, hash2(id + 31.0) - 0.5, hash2(id + 47.0) - 0.5) * 0.018 + vec3(0.0, noise3(vP * 6.0) - 0.5, noise3(vP * 6.0 + 9.0) - 0.5) * 0.007);
    base = mix(base, vec3(0.16, 0.15, 0.14), j); rough = mix(rough, 0.9, j);
  } else if (kind == 3.0) {
    // hliníkové lamely podél koleje, mezi nimi tmavá mezera
    float s = vP.x / 0.1, a = fwidth(s), d = abs(fract(s) - 0.5), gap = smoothstep(0.38 - a, 0.38 + a, d);
    base *= mix(1.0 - 0.9 * gap, 0.78, smoothstep(0.35, 1.0, a));
    base *= 1.0 - 0.6 * joint(vP.z / 2.5, 0.0025);
  } else if (kind == 4.0) {
    // tmavý leštěný kámen se světlými žilkami
    vec3 q = vec3(vP.x + vP.z, vP.y * 0.8 + vP.z * 0.35, vP.z - vP.x);
    float a = noise3(q * 2.1) * 0.6 + noise3(q * 5.3) * 0.4, warp = noise3(q * 3.1 + 7.0) + 0.5 * noise3(q * 9.0);
    float v = noise3(vec3(q.x * 1.2 + q.y * 1.7, q.y * 0.35, q.z * 0.5) + warp * 0.85);
    float grain = noise3(vP * 70.0) * 0.6 + noise3(vP * 160.0) * 0.4, near = smoothstep(9.0, 2.0, length(vEye - vP));
    base *= uStone * (0.7 + 0.5 * a + near * 0.5 * (grain - 0.5));
    base += vec3(0.075, 0.068, 0.058) * pow(1.0 - abs(v * 2.0 - 1.0), 30.0) * smoothstep(0.35, 0.7, a) * (0.4 + 0.9 * grain);
    float j = joint((vP.y - ${f(HALL.floor)}) / 1.1, 0.002); base *= 1.0 - 0.6 * j;
  } else if (kind == 5.0) {
    base *= 0.82 + 0.26 * noise3(vP * 1.4) + 0.1 * noise3(vP * 38.0);
  } else if (kind == 6.0) {
    // světlé klenební panely se spárami napříč
    base *= (0.95 + 0.08 * noise3(vP * 2.3) + 0.04 * noise3(vP * 45.0)) * (1.0 - 0.45 * joint(vP.z / 1.25, 0.004));
  }
  if (vS.w > 0.0) diffuseColor.rgb = base * vS.w;
  else {
    float light = strips(vP, n);
    // schodiště za čelní stěnou má vlastní svítidla
    if (vP.z > ${f(HALL.far + 0.02)} && trackGap(vP.x) > 2.3) light = 0.3 + 0.22 * max(n.y, 0.0) + 0.12 * abs(n.z);
    // kouty haly, sloupy a stojící lidé
    vec3 away = 1.0 - abs(n);
    float corner = (1.0 - 0.42 * away.x * exp(-max(min(vP.x - ${f(h.x0)}, ${f(h.x1)} - vP.x), 0.0) / 0.38)) * (1.0 - 0.34 * away.y * exp(-max(vP.y - ${f(HALL.floor)}, 0.0) / 0.32)) * (1.0 - ${h.flat ? '0.3' : '0.0'} * away.y * exp(-max(${f(h.ceiling)} - vP.y, 0.0) / 0.4));
    float foot = 1.0;
    if (n.y > 0.5 && vP.y < ${f(HALL.floor + 0.02)}) {
      foot = 1.0 - 0.6 * exp(-columnGap(vP.xz) / 0.24);
      for (int i = 0; i < ${MAX_FOLK}; i++) foot *= 1.0 - 0.62 * exp(-dot(vP.xz - uFolk[i], vP.xz - uFolk[i]) / 0.05) - 0.2 * exp(-dot(vP.xz - uFolk[i], vP.xz - uFolk[i]) / 0.35);
    }
    // pod úrovní nástupiště je jen zbytek světla
    float pit = mix(0.3, 1.0, smoothstep(0.0, ${f(HALL.floor)}, vP.y));
    vec3 bounce = mix(vec3(0.2, 0.185, 0.165), vec3(0.15, 0.15, 0.15), n.y * 0.5 + 0.5);
    vec3 warm = vec3(1.0, 0.945, 0.86);
    vec3 r = reflect(-view, n);
    float gloss = 1.0 - rough, fr = pow(1.0 - clamp(dot(n, view), 0.0, 1.0), 5.0) * gloss * gloss;
    vec3 f0 = mix(vec3(0.04), base, vS.z), mirror = hall(vP + n * 0.01, r, rough) * mix(foot, 1.0, 0.4) * pit;
    diffuseColor.rgb = base * (1.0 - vS.z) * (light * 1.5 * warm + bounce * 1.25) * corner * foot * pit + mirror * (f0 + (1.0 - f0) * fr) * mix(1.0, 0.35, rough) * corner;
  }`;

/** `userData.shared`: materiál přežije jízdu, program se nepřekládá znovu */
export function stationMaterial(h: HallSpec): { material: THREE.MeshBasicMaterial; uniforms: StationUniforms } {
  const uniforms: StationUniforms = { uLine: { value: new THREE.Color() }, uFolk: { value: Array.from({ length: MAX_FOLK }, () => new THREE.Vector2(1e4, 1e4)) }, uSeed: { value: 0 }, uTile: { value: new THREE.Color() }, uStone: { value: new THREE.Color() } };
  const material = new THREE.MeshBasicMaterial({ vertexColors: true });
  material.userData.shared = true;
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vP; varying vec3 vN; varying vec3 vEye; varying vec4 vS;\nattribute vec4 aSurf;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vP = position; vN = normal; vS = aSurf; vEye = transpose(mat3(modelMatrix)) * (cameraPosition - modelMatrix[3].xyz);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>${common(h)}`).replace('#include <color_fragment>', shade(h));
  };
  material.customProgramCacheKey = () => `ultra-metro-${h.id}`;
  return { material, uniforms };
}
