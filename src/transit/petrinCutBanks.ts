// Dno a svahy zářezu lanovky pod lávkou u Hladové zdi (world/petrinCut.ts): dno drží jeden sklon napříč, svahy jdou z jeho okraje
// k nakreslenému terénu na obrysu výřezu. Pod lávkou jsou místo svahů zděné opěry. Stejná plocha platí pro kolej, chůzi i kameru.
import * as THREE from 'three';
import type { Seg } from '../world/Collision';
import { curve, inPetrinCut, PETRIN_ABUTMENT, PETRIN_CUT_BRIDGE, PETRIN_CUT_FLOOR, PETRIN_CUT_FROM, PETRIN_CUT_STATIONS, PETRIN_CUT_TO, petrinAt, petrinAxis, petrinEdges, petrinPoint } from '../world/petrinCut';

type Ground = (x: number, z: number) => number;
type V = [number, number, number];
/** délka přechodu dna do příčně skloněného terénu na obou koncích, krok řezů, přesah svahu pod okolní terén (m) */
const BLEND = 7, STEP = 1, LIP = 0.3;
/** dělení svahu od paty k okraji a počet řádků zdiva opěry */
const ACROSS = [0, 0.12, 0.3, 0.5, 0.7, 0.88, 1], COURSES = 9;
const GRASS = new THREE.Color('#56703a'), SOIL = new THREE.Color('#7d6d4e'), STONE = new THREE.Color('#9a8e76'), GUTTER = new THREE.Color('#77736a');

export class PetrinCut {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly segs: Seg[] = [];
  private readonly profile: readonly (readonly number[])[];

  /** `terrain` = nakreslený povrch bez zářezu */
  constructor(private readonly terrain: Ground) {
    const top = (s: number) => terrain(...petrinPoint(s, petrinAxis(s))), end = (s: number) => [s, top(s), (top(s + 3) - top(s - 3)) / 6], B = PETRIN_CUT_BRIDGE;
    this.profile = [end(PETRIN_CUT_FROM), [B.s, B.y, B.grade], end(PETRIN_CUT_TO)];
    this.build();
  }

  /** dno na ose koleje */
  floor(s: number): number { return curve(this.profile, s); }

  /** plocha zářezu, mimo něj undefined */
  height(x: number, z: number): number | undefined {
    if (!inPetrinCut(x, z)) return undefined;
    const { s, u } = petrinAt(x, z);
    return this.at(s, u);
  }

  /** povrch pod kolejí; `drawn` = terén mimo zářez */
  surface(x: number, z: number, drawn: number): number { return this.height(x, z) ?? drawn; }

  private at(s: number, u: number): number {
    const c = petrinAxis(s), off = u - c, side = off < 0 ? 0 : 1, edge = petrinEdges(s)[side], toe = c + (side ? 1 : -1) * PETRIN_CUT_FLOOR;
    const k = Math.min(1, Math.max(0, Math.min(s - PETRIN_CUT_FROM, PETRIN_CUT_TO - s) / BLEND)), soft = k * k * (3 - 2 * k);
    const bed = (v: number): number => { const y = this.floor(s); return soft === 1 ? y : this.terrain(...petrinPoint(s, v)) * (1 - soft) + y * soft; };
    if (Math.abs(off) <= PETRIN_CUT_FLOOR) return bed(u);
    const t = Math.min(1, (u - toe) / (edge - toe)), low = bed(toe);
    return low + (this.terrain(...petrinPoint(s, edge)) - low) * t;
  }

  private build(): void {
    const [w0, w1] = PETRIN_ABUTMENT, wall = (s: number) => s >= w0 && s <= w1, S: number[] = [];
    // řezy po metru a na všech zlomech obrysu, u opěr po půl kvádru
    const knots = PETRIN_CUT_STATIONS;
    for (let k = 1; k < knots.length; k++) {
      const [a, b] = [knots[k - 1], knots[k]], n = Math.max(1, Math.round((b - a) / (wall(a) && wall(b) ? 0.52 : STEP)));
      for (let i = 0; i < n; i++) S.push(a + (b - a) * i / n);
    }
    S.push(PETRIN_CUT_TO);
    const [ax, az] = petrinPoint(0, 0);
    for (const side of [0, 1] as const) {
      const sign = side ? 1 : -1, [bx, bz] = petrinPoint(0, sign), to: V = [(ax - bx) * 0.2, 1, (az - bz) * 0.2];
      const span = (s: number) => [petrinAxis(s) + sign * PETRIN_CUT_FLOOR, petrinEdges(s)[side]];
      const flat = (s: number, u: number, lift = 0): V => { const [x, z] = petrinPoint(s, u); return [x, this.at(s, u) + lift, z]; };
      // svah: mírně zvlněný, u paty a na okraji přesně na ploše pro chůzi
      const bank = (s: number, t: number): V => { const [toe, edge] = span(s); return flat(s, toe + (edge - toe) * t, 0.02 + 0.3 * t * (1 - t) * field(s / 2.3, t * 2 + side * 40)); };
      const shaded = (s: number, t: number): Corner => {
        const p = bank(s, t), a = bank(s - 0.4, t), b = bank(s + 0.4, t), c = bank(s, Math.max(0, t - 0.1)), d = bank(s, Math.min(1, t + 0.1));
        const n = facing(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - c[0], d[1] - c[1], d[2] - c[2]]), to);
        // hlína jen v plynulých skvrnách u paty, k okraji přechází do okolního trávníku
        const soil = smooth(0.15, 0.85, 0.62 - t + 0.55 * field(s / 3.1 + 17, t * 1.6 + side * 23)), tone = 1 + 0.1 * field(s / 1.3, t * 5 + side * 9);
        const k = GRASS.clone().lerp(SOIL, soil).multiplyScalar(tone);
        return { p, n, c: k };
      };
      for (let i = 1; i < S.length; i++) {
        const s0 = S[i - 1], s1 = S[i], g0 = span(s0), g1 = span(s1);
        this.quad(flat(s0, g0[0] - sign * 0.4, 0.01), flat(s1, g1[0] - sign * 0.4, 0.01), flat(s1, g1[0], 0.02), flat(s0, g0[0], 0.02), to, GUTTER);
        if (wall(s0) && wall(s1)) {
          const at = (s: number, g: number[], t: number): V => flat(s, g[0] + (g[1] - g[0]) * t, 0.02), column = Math.round((s0 - w0) / (s1 - s0));
          for (let q = 0; q < COURSES; q++) {
            const block = Math.floor((column + q % 2) / 2), shade = 0.94 + 0.1 * noise(block * 5.3 + q * 11.7 + side * 31);
            this.quad(at(s0, g0, q / COURSES), at(s1, g1, q / COURSES), at(s1, g1, (q + 1) / COURSES), at(s0, g0, (q + 1) / COURSES), to, STONE.clone().multiplyScalar(shade));
          }
          const a = flat(s0, g0[0]), b = flat(s1, g1[0]);
          this.segs.push({ ax: a[0], az: a[2], bx: b[0], bz: b[2], base: Math.min(a[1], b[1]) - 0.5, top: Math.max(flat(s0, g0[1])[1], flat(s1, g1[1])[1]), id: -7104 });
        } else {
          for (let q = 1; q < ACROSS.length; q++) this.patch(shaded(s0, ACROSS[q - 1]), shaded(s1, ACROSS[q - 1]), shaded(s1, ACROSS[q]), shaded(s0, ACROSS[q]), to);
        }
        // přesah pod okolní terén
        const lip = (s: number, g: number[]): Corner => { const [x, z] = petrinPoint(s, g[1] + sign * LIP), e = shaded(s, 1); return { ...e, p: [x, this.terrain(x, z) - 0.1, z] }; };
        this.patch(shaded(s0, 1), shaded(s1, 1), lip(s1, g1), lip(s0, g0), to);
      }
    }
  }

  /** hladce stínovaný čtyřúhelník s lícem ke `to` */
  private patch(a: Corner, b: Corner, c: Corner, d: Corner, to: V): void {
    for (const t of [[a, b, c], [a, c, d]]) {
      const n = cross(minus(t[1].p, t[0].p), minus(t[2].p, t[0].p));
      if (Math.hypot(...n) < 1e-6) continue;
      for (const v of dot(n, to) < 0 ? [t[0], t[2], t[1]] : t) { this.position.push(...v.p); this.normal.push(...v.n); this.color.push(v.c.r, v.c.g, v.c.b); }
    }
  }

  /** čtyřúhelník s lícem ke `to` (dovnitř zářezu a nahoru) */
  private quad(a: V, b: V, c: V, d: V, to: V, color: THREE.Color): void {
    for (const t of [[a, b, c], [a, c, d]] as const) {
      const [e, f] = [1, 2].map((k) => [0, 1, 2].map((i) => t[k][i] - t[0][i]));
      let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
      const len = Math.hypot(...n), flip = n[0] * to[0] + n[1] * to[1] + n[2] * to[2] < 0;
      if (len < 1e-6) continue;
      n = n.map((v) => (flip ? -v : v) / len);
      for (const v of flip ? [t[0], t[2], t[1]] : t) { this.position.push(...v); this.normal.push(...n); this.color.push(color.r, color.g, color.b); }
    }
  }
}
/**
 * Materiál svahů: barvy vrcholů s kresbou podle polohy ve světě (trsy a suchá místa v trávě, hrudky v hlíně, zrno kamene).
 * Bez textury; drobná kresba s odstupem přejde v průměr, aby se netřpytila.
 */
export function bankMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBank;\nvarying float vFacing;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBank = (modelMatrix * vec4(transformed, 1.0)).xyz; vFacing = dot(normal.xz, vec2(0.2043, 0.9789));');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vBank;
varying float vFacing;
float bankHash(vec2 p) { p = fract(mod(p, 256.0) * vec2(0.1031, 0.11369)); p += dot(p, p + 34.56); return fract(p.x * p.y); }
float bankNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(bankHash(i), bankHash(i + vec2(1.0, 0.0)), f.x), mix(bankHash(i + vec2(0.0, 1.0)), bankHash(i + 1.0), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  // napříč svahem výška i vzdálenost od koleje; znaménko podle strany, jinak by se na jednom boku odečetly a kresba se protáhla
  vec2 q = vec2(dot(vBank.xz, vec2(-0.9789, 0.2043)), vBank.y - (vFacing < 0.0 ? -0.6 : 0.6) * dot(vBank.xz, vec2(0.2043, 0.9789)));
  float px = length(fwidth(q)), fine = 1.0 - smoothstep(0.012, 0.05, px), mid = 1.0 - smoothstep(0.08, 0.3, px);
  float green = smoothstep(0.0, 0.045, diffuseColor.g - diffuseColor.r);
  float patchy = bankNoise(q * 0.8), clump = mix(0.5, bankNoise(q * vec2(5.0, 4.0) + 31.0), mid), blade = mix(0.5, bankNoise(q * vec2(42.0, 15.0) + 7.0), fine), grit = mix(0.5, bankNoise(q * 24.0 + 90.0), fine);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.17, 0.08), green * 0.55 * smoothstep(0.52, 0.85, patchy * 0.5 + clump * 0.5));
  diffuseColor.rgb *= 0.62 + 0.28 * patchy + 0.3 * clump + mix(0.35 * grit, 0.55 * blade, green) - 0.1 * green;
}`);
  };
  mat.customProgramCacheKey = () => 'svah-zarezu';
  return mat;
}

interface Corner { p: V; n: V; c: THREE.Color }
const minus = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (e: V, f: V): V => [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
/** jednotková normála na stranu `to` */
function facing(n: V, to: V): V { const k = (dot(n, to) < 0 ? -1 : 1) / (Math.hypot(...n) || 1); return [n[0] * k, n[1] * k, n[2] * k]; }
const smooth = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** plynulý šum −1 až 1 */
function field(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j), at = (a: number, b: number) => noise(a * 1.37 + b * 57.11);
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
}
/** pevný šum −1 až 1 */
function noise(v: number): number { const x = Math.sin(v * 12.9898) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; }

/** Osa trati lanovky srovnaná s kolejí z OSM (`petrinAxis`); `shape` = trasa PID v libovolném směru. */
export function funicularShape(shape: readonly number[]): number[] {
  const down = shape[0] < shape[shape.length - 2], pts: [number, number][] = [];
  for (let i = 0; i < shape.length; i += 2) pts.push([shape[i], shape[i + 1]]);
  if (down) pts.reverse();
  const out: [number, number][] = [];
  pts.forEach((p, i) => {
    out.push(p);
    const q = pts[i + 1];
    if (!q) return;
    const a = petrinAt(...p), b = petrinAt(...q);
    for (let s = Math.ceil(a.s / 2) * 2 + 2; s < b.s - 2; s += 2) if (petrinAxis(s)) { const t = (s - a.s) / (b.s - a.s), u = a.u + (b.u - a.u) * t; out.push(petrinPoint(s, u + petrinAxis(s))); }
  });
  if (down) out.reverse();
  return out.flat();
}
