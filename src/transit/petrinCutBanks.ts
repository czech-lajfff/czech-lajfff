// Dno a svahy zářezu lanovky mezi mostem u Nebozízku a horní stanicí (world/petrinCut.ts): dno je napříč rovné a podél v jedné přímce,
// svahy jdou z jeho okraje k nakreslenému terénu na obrysu výřezu, za mostem dolů a dál nahoru. Pod lávkou u Hladové zdi a před portálem
// stanice jsou místo svahů zdi, pod lávkou až k náspu cihlové s korunou po stupních a plotem. Stejná plocha platí pro kolej, chůzi i kameru.
import * as THREE from 'three';
import type { Seg } from '../world/Collision';
import { petrinLine } from '../data/petrinHeights';
import { BRICK_GLSL } from './funicularCutWalls';
import { inPetrinCut, PETRIN_BRICK_FROM, PETRIN_CUT_FLOOR, PETRIN_CUT_FROM, PETRIN_CUT_STATIONS, PETRIN_PORTAL, PETRIN_WALLS, petrinAt, petrinAxis, petrinEdges, petrinPoint } from '../world/petrinCut';

type Ground = (x: number, z: number) => number;
type V = [number, number, number];
/** koruna cihlové zdi: přesah nad líc, šířka za lícem, výška pásu a nejmenší výška nad terénem; stupně podle fotografie z lávky */
const CROWN = { lip: 0.05, out: 0.32, band: 0.25, over: 0.12, step: 0.4 } as const, CROWN_STEPS = [387, 396, 403, 409, 414.6] as const;
/** plot na koruně: výška a rozteč sloupků */
const FENCE = 1.2, POST_GAP = 3;
/** krok řezů a přesah svahu pod okolní terén (m) */
const STEP = 1.5, LIP = 0.3;
/** dělení svahu od paty k okraji a počet řádků zdiva opěry */
const ACROSS = [0, 0.12, 0.3, 0.5, 0.7, 0.88, 1], COURSES = 9;
const GRASS = new THREE.Color('#56703a'), SOIL = new THREE.Color('#7d6d4e'), STONE = new THREE.Color('#9a8e76'), BRICK = new THREE.Color('#7d6054'), IRON = new THREE.Color('#33383b'), GUTTER = new THREE.Color('#77736a'), CONCRETE = new THREE.Color('#a5a9af');

export class PetrinCut {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  /** u cihel metry podél zdi a pod korunou, jinde `PLAIN` */
  readonly uv: number[] = [];
  readonly segs: Seg[] = [];

  /** `terrain` = nakreslený povrch bez zářezu */
  constructor(private readonly terrain: Ground) { this.build(); }

  /** dno na ose koleje */
  floor(s: number): number { return petrinLine(s); }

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
    const low = this.floor(s);
    if (Math.abs(off) <= PETRIN_CUT_FLOOR) return low;
    const t = Math.min(1, (u - toe) / (edge - toe));
    return s > PETRIN_PORTAL + 1e-6 ? low : low + (this.terrain(...petrinPoint(s, edge)) - low) * t;
  }

  private build(): void {
    const wallAt = (s0: number, s1: number) => PETRIN_WALLS.find(([a, b]) => s0 >= a - 1e-6 && s1 <= b + 1e-6), S: number[] = [];
    // řezy po metru a na všech zlomech obrysu, u opěr po půl kvádru
    const knots = [...new Set([...PETRIN_CUT_STATIONS.filter((s) => s <= PETRIN_PORTAL), ...CROWN_STEPS])].sort((a, b) => a - b);
    for (let k = 1; k < knots.length; k++) {
      const [a, b] = [knots[k - 1], knots[k]], n = Math.max(1, Math.round((b - a) / (wallAt(a, b) === PETRIN_WALLS[1] ? 0.52 : STEP)));
      for (let i = 0; i < n; i++) S.push(a + (b - a) * i / n);
    }
    S.push(PETRIN_PORTAL);
    const [ax, az] = petrinPoint(0, 0);
    for (const side of [0, 1] as const) {
      const sign = side ? 1 : -1, [bx, bz] = petrinPoint(0, sign), to: V = [(ax - bx) * 0.2, 1, (az - bz) * 0.2];
      const span = (s: number) => [petrinAxis(s) + sign * PETRIN_CUT_FLOOR, petrinEdges(s)[side]];
      const flat = (s: number, u: number, lift = 0): V => { const [x, z] = petrinPoint(s, u); return [x, this.at(s, u) + lift, z]; };
      // svah: mírně zvlněný, u paty a na okraji přesně na ploše pro chůzi
      const bank = (s: number, t: number): V => { const [toe, edge] = span(s); return flat(s, toe + (edge - toe) * t, 0.02 + 0.3 * t * (1 - t) * field(s / 2.3, t * 2 + side * 40)); };
      // Nakreslený terén se mezi řezy láme; okraj svahu se zvedne tak, aby ho rovná hrana nikde nepodběhla a nebylo pod terén vidět.
      const rim = (s: number): V => { const [x, z] = petrinPoint(s, span(s)[1]); return [x, this.terrain(x, z), z]; };
      const gap = S.slice(1).map((s1, i) => { const s0 = S[i], a = rim(s0)[1], b = rim(s1)[1]; return Math.max(0, ...[0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9].map((k) => rim(s0 + (s1 - s0) * k)[1] - a - (b - a) * k)); });
      const lift = new Map(S.map((s, i) => [s, Math.max(gap[i - 1] ?? 0, gap[i] ?? 0)]));
      const shaded = (s: number, t: number): Corner => {
        const p = bank(s, t);
        if (t === 1) p[1] += lift.get(s)!;
        const a = bank(s - 0.4, t), b = bank(s + 0.4, t), c = bank(s, Math.max(0, t - 0.1)), d = bank(s, Math.min(1, t + 0.1));
        const n = facing(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - c[0], d[1] - c[1], d[2] - c[2]]), to);
        // hlína jen v plynulých skvrnách u paty, k okraji přechází do okolního trávníku
        const soil = smooth(0.15, 0.85, 0.62 - t + 0.55 * field(s / 3.1 + 17, t * 1.6 + side * 23)), tone = 1 + 0.1 * field(s / 1.3, t * 5 + side * 9);
        const k = GRASS.clone().lerp(SOIL, soil).multiplyScalar(tone);
        return { p, n, c: k };
      };
      for (let i = 1; i < S.length; i++) {
        const s0 = S[i - 1], s1 = S[i], g0 = span(s0), g1 = span(s1);
        this.quad(flat(s0, g0[0] - sign * 0.4, 0.01), flat(s1, g1[0] - sign * 0.4, 0.01), flat(s1, g1[0], 0.02), flat(s0, g0[0], 0.02), to, GUTTER);
        const wall = wallAt(s0, s1);
        if (!wall && s0 >= PETRIN_BRICK_FROM[side] - 1e-6 && s1 <= PETRIN_WALLS[0][0] + 1e-6) { this.brick(s0, s1, side, flat(s1, g1[1], 0.02 + lift.get(s1)!)[1]); continue; }
        if (wall === PETRIN_WALLS[0]) {
          const p = [flat(s0, g0[0]), flat(s1, g1[0]), flat(s1, g1[1], 0.02 + lift.get(s1)!), flat(s0, g0[1], 0.02 + lift.get(s0)!)] as const;
          this.quad(...p, to, BRICK, [[s0, p[3][1] - p[0][1] + 0.25], [s1, p[2][1] - p[1][1] + 0.25], [s1, 0.25], [s0, 0.25]]);
          this.segs.push({ ax: p[0][0], az: p[0][2], bx: p[1][0], bz: p[1][2], base: Math.min(p[0][1], p[1][1]) - 0.5, top: Math.max(p[2][1], p[3][1]), id: -7104 });
        } else if (wall) {
          const at = (s: number, g: number[], t: number): V => flat(s, g[0] + (g[1] - g[0]) * t, 0.02 + (t === 1 ? lift.get(s)! : 0)), column = Math.round((s0 - wall[0]) / (s1 - s0));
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
      // líc horní opěry mostu s křídlem: od paty v terénu po povrch náspu
      const s = PETRIN_CUT_FROM, [px, pz] = petrinPoint(s - 1, 0), [qx, qz] = petrinPoint(s, 0), down: V = [px - qx, 0, pz - qz], g = span(s), ends = [petrinAxis(s), ...ACROSS.map((t) => g[0] + (g[1] - g[0]) * t)];
      for (let i = 1; i < ends.length; i++) {
        const foot = (u: number): V => { const [x, z] = petrinPoint(s, u); return [x, Math.min(this.terrain(x, z), this.at(s, u)) - 0.3, z]; };
        this.quad(foot(ends[i - 1]), foot(ends[i]), flat(s, ends[i], 0.02), flat(s, ends[i - 1], 0.02), down, CONCRETE);
      }
    }
  }

  /** Výška koruny cihlové zdi: v každém stupni klesá k terénu, na jeho začátku o `CROWN.step` vyskočí. */
  private crown(s: number, side: 0 | 1, from: number): number {
    const i = CROWN_STEPS.findIndex((a, k) => from >= a - 1e-6 && from < CROWN_STEPS[k + 1] - 1e-6), [a, b] = [CROWN_STEPS[i], CROWN_STEPS[i + 1]], sign = side ? 1 : -1, edge = petrinEdges(s)[side];
    const land = Math.max(this.floor(s), ...[-0.05, 0, 0.15, CROWN.out + 0.05].map((k) => this.terrain(...petrinPoint(s, edge + sign * k))));
    return land + CROWN.over + CROWN.step * (b - s) / (b - a);
  }

  /** díl cihlové zdi od řezu `s0` k `s1`: šikmý líc, pás a vršek koruny, rub do terénu a plot */
  private brick(s0: number, s1: number, side: 0 | 1, pier: number): void {
    const sign = side ? 1 : -1, y0 = this.crown(s0, side, s0), y1 = this.crown(s1, side, s0), [px, pz] = petrinPoint(0, 0), [qx, qz] = petrinPoint(0, sign), [rx, rz] = petrinPoint(1, 0);
    const inn: V = [px - qx, 0.1, pz - qz], out: V = [qx - px, 0, qz - pz], up: V = [0, 1, 0], ahead: V = [rx - px, 0, rz - pz], back: V = [px - rx, 0, pz - rz];
    const at = (s: number, u: number, y: number): V => { const [x, z] = petrinPoint(s, u); return [x, y, z]; };
    const toe = (s: number) => petrinAxis(s) + sign * PETRIN_CUT_FLOOR, edge = (s: number) => petrinEdges(s)[side], face = (s: number) => edge(s) - sign * CROWN.lip, rear = (s: number) => edge(s) + sign * CROWN.out;
    const foot = (s: number) => this.floor(s), low = (s: number, y: number) => Math.min(y, this.terrain(...petrinPoint(s, rear(s))) - 0.2), { band } = CROWN;
    this.quad(at(s0, toe(s0), foot(s0)), at(s1, toe(s1), foot(s1)), at(s1, edge(s1), y1 - band), at(s0, edge(s0), y0 - band), inn, BRICK, [[s0, y0 - foot(s0)], [s1, y1 - foot(s1)], [s1, band], [s0, band]]);
    this.quad(at(s0, face(s0), y0 - band), at(s1, face(s1), y1 - band), at(s1, edge(s1), y1 - band), at(s0, edge(s0), y0 - band), [0, -1, 0], BRICK, [[s0, 0.249], [s1, 0.249], [s1, 0.2], [s0, 0.2]]);
    this.quad(at(s0, face(s0), y0 - band), at(s1, face(s1), y1 - band), at(s1, face(s1), y1), at(s0, face(s0), y0), inn, BRICK, [[s0, 0.249], [s1, 0.249], [s1, 0], [s0, 0]]);
    this.quad(at(s0, face(s0), y0), at(s1, face(s1), y1), at(s1, rear(s1), y1), at(s0, rear(s0), y0), up, BRICK, [[s0, 0], [s1, 0], [s1, 0.249], [s0, 0.249]]);
    this.quad(at(s0, rear(s0), low(s0, y0)), at(s1, rear(s1), low(s1, y1)), at(s1, rear(s1), y1), at(s0, rear(s0), y0), out, BRICK, [[s0, 0.249], [s1, 0.249], [s1, 0], [s0, 0]]);
    // čelo stupně nebo začátku zdi, na konci u opěry lávky opačné
    const cap = (s: number, y: number, bottom: number, n: V): void => this.quad(at(s, face(s), bottom), at(s, rear(s), bottom), at(s, rear(s), y), at(s, face(s), y), n, BRICK, [[0, y - bottom + band], [CROWN.out + CROWN.lip, y - bottom + band], [CROWN.out + CROWN.lip, band], [0, band]]);
    // nižší koruna = položenější líc: na stupni a u opěry lávky mezi oběma líci zbývá klín
    const wedge = (s: number, low: number, high: number, n: V): void => this.quad(at(s, toe(s), foot(s)), at(s, edge(s), low), at(s, edge(s), (low + high) / 2), at(s, edge(s), high), n, BRICK, [[0.45, high - foot(s) + band], [0, high - low + band], [0, (high - low) / 2 + band], [0, band]]);
    const first = s0 <= PETRIN_BRICK_FROM[side] + 1e-6;
    if (first) {
      cap(s0, y0, Math.min(foot(s0), low(s0, y0)) - 0.1, back);
      this.quad(at(s0, toe(s0), foot(s0) - 0.1), at(s0, edge(s0), foot(s0) - 0.1), at(s0, edge(s0), y0 - band), at(s0, toe(s0), foot(s0)), back, BRICK, [[0, 1], [0.45, 1], [0.45, band], [0, 0.9]]);
    } else if (CROWN_STEPS.some((a) => Math.abs(a - s0) < 1e-6)) { const below = this.crown(s0, side, s0 - 0.1) - band; cap(s0, y0, below, back); wedge(s0, below, y0 - band, back); }
    if (s1 >= PETRIN_WALLS[0][0] - 1e-6) { cap(s1, y1, low(s1, y1), ahead); if (pier < y1 - band) wedge(s1, pier, y1 - band, ahead); else wedge(s1, y1 - band, pier, back); }
    const [ax, , az] = at(s0, toe(s0), 0), [bx, , bz] = at(s1, toe(s1), 0);
    this.segs.push({ ax, az, bx, bz, base: Math.min(foot(s0), foot(s1)) - 0.5, top: Math.max(y0, y1), id: -7104 });
    this.fence(s0, s1, side, y0, y1, first);
  }

  /** plot na koruně: sloupky po `POST_GAP`, na stupni jeden od nižší koruny až nad vyšší dráty, a tři dráty */
  private fence(s0: number, s1: number, side: 0 | 1, y0: number, y1: number, first: boolean): void {
    const sign = side ? 1 : -1, u = (s: number) => petrinEdges(s)[side] + sign * 0.2, at = (s: number, d: number, y: number): V => { const [x, z] = petrinPoint(s, u(s) + d); return [x, y, z]; };
    const [px, pz] = petrinPoint(0, 0), [qx, qz] = petrinPoint(0, 1), [rx, rz] = petrinPoint(1, 0), across: V = [qx - px, 0, qz - pz], along: V = [rx - px, 0, rz - pz], neg = (v: V): V => [-v[0], 0, -v[2]];
    const post = (s: number, y: number, low = y): void => {
      const w = 0.03;
      for (const k of [-1, 1] as const) {
        this.quad(at(s - w, k * w, low - 0.05), at(s + w, k * w, low - 0.05), at(s + w, k * w, y + FENCE), at(s - w, k * w, y + FENCE), k > 0 ? across : neg(across), IRON);
        this.quad(at(s + k * w, -w, low - 0.05), at(s + k * w, w, low - 0.05), at(s + k * w, w, y + FENCE), at(s + k * w, -w, y + FENCE), k > 0 ? along : neg(along), IRON);
      }
    };
    const jump = !first && CROWN_STEPS.some((a) => Math.abs(a - s0) < 1e-6);
    if (jump) post(s0, y0, this.crown(s0, side, s0 - 0.1));
    else if (first || Math.floor((s0 + 0.01) / POST_GAP) !== Math.floor((s1 + 0.01) / POST_GAP)) post(s0 + 0.04, y0);
    if (s1 >= PETRIN_WALLS[0][0] - 1e-6) post(s1 - 0.04, y1);
    for (const h of [0.4, 0.8, FENCE - 0.03]) for (const k of [-1, 1] as const) {
      const r = h > 1 ? 0.018 : 0.007;
      this.quad(at(s0, k * 0.004, y0 + h - r), at(s1, k * 0.004, y1 + h - r), at(s1, k * 0.004, y1 + h + r), at(s0, k * 0.004, y0 + h + r), k > 0 ? across : neg(across), IRON);
    }
    const [ax, , az] = at(s0, 0, 0), [bx, , bz] = at(s1, 0, 0);
    this.segs.push({ ax, az, bx, bz, base: Math.min(y0, y1) - 1, top: Math.max(y0, y1) + FENCE, id: -7104 });
  }

  /** hladce stínovaný čtyřúhelník s lícem ke `to` */
  private patch(a: Corner, b: Corner, c: Corner, d: Corner, to: V): void {
    for (const t of [[a, b, c], [a, c, d]]) {
      const n = cross(minus(t[1].p, t[0].p), minus(t[2].p, t[0].p));
      if (Math.hypot(...n) < 1e-6) continue;
      for (const v of dot(n, to) < 0 ? [t[0], t[2], t[1]] : t) { this.position.push(...v.p); this.normal.push(...v.n); this.color.push(v.c.r, v.c.g, v.c.b); this.uv.push(0, PLAIN); }
    }
  }

  /** čtyřúhelník s lícem ke `to` (dovnitř zářezu a nahoru) */
  private quad(a: V, b: V, c: V, d: V, to: V, color: THREE.Color, uv?: readonly (readonly [number, number])[]): void {
    for (const [t, i] of [[[a, b, c], [0, 1, 2]], [[a, c, d], [0, 2, 3]]] as const) {
      const [e, f] = [1, 2].map((k) => [0, 1, 2].map((i) => t[k][i] - t[0][i]));
      let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
      const len = Math.hypot(...n), flip = n[0] * to[0] + n[1] * to[1] + n[2] * to[2] < 0;
      if (len < 1e-6) continue;
      n = n.map((v) => (flip ? -v : v) / len);
      for (const k of flip ? [0, 2, 1] : [0, 1, 2]) { this.position.push(...t[k]); this.normal.push(...n); this.color.push(color.r, color.g, color.b); this.uv.push(...(uv?.[i[k]] ?? [0, PLAIN])); }
    }
  }
}
/** druhá souřadnice `uv` ploch bez cihel */
const PLAIN = -9;
/**
 * Materiál svahů: barvy vrcholů s kresbou podle polohy ve světě (trsy a suchá místa v trávě, hrudky v hlíně, zrno kamene).
 * Bez textury; drobná kresba s odstupem přejde v průměr, aby se netřpytila.
 */
export function bankMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBank;\nvarying float vFacing;\nvarying vec2 vBrick;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBrick = uv; vBank = (modelMatrix * vec4(transformed, 1.0)).xyz; vFacing = dot(normal.xz, vec2(0.2043, 0.9789));');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vBank;
varying float vFacing;
varying vec2 vBrick;
float bankHash(vec2 p) { p = fract(mod(p, 256.0) * vec2(0.1031, 0.11369)); p += dot(p, p + 34.56); return fract(p.x * p.y); }
float bankNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(bankHash(i), bankHash(i + vec2(1.0, 0.0)), f.x), mix(bankHash(i + vec2(0.0, 1.0)), bankHash(i + 1.0), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
if (vBrick.y > -1.0) ${BRICK_GLSL} else {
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
