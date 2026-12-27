// Zdi zářezu lanovky u Újezdu podle fotografií z lávky (Commons, Lopatalopez, 2. 10. 2026): červené režné cihly s korunou
// z cihel na výšku, nahoře drátěný plot s černými sloupky, dole žlab mezi deskou a zdí. Rozměry jsou odhad.
import * as THREE from 'three';
import type { Seg } from '../world/Collision';
import { FOOTBRIDGE_SOFFIT } from '../world/funicularFootbridge';
import { CUT_END, CUT_HALF, CUT_WALL, UJEZD_HALL, type FunicularCut } from './funicularCut';
import { SLAB_HALF } from './funicularTrack';

type V = [number, number, number];
interface Part { position: number[]; normal: number[]; color: number[]; uv: number[] }
const part = (): Part => ({ position: [], normal: [], color: [], uv: [] });
/** lávka OSM 25915876: mezi těmito x zeď končí pod deskou a plot nahrazuje její zábradlí */
const BRIDGE = [-1296.85, -1292.65] as const;
/** koruna: přesah nad líc, vnější hrana, výška nad terénem; plot nad ní */
const LIP = 0.04, OUTER = CUT_HALF + 0.28, CROWN = 0.3, FENCE = 1.2, POST = 2.5, STEP = 3;
const BRICK = new THREE.Color('#8f4a38'), GUTTER = new THREE.Color('#77736a'), IRON = new THREE.Color('#1f2224');

export class FunicularCutWalls {
  /** režné zdivo; uv = metry podél zdi a metry pod korunou */
  readonly brick = part();
  /** žlab a plot */
  readonly rest = part();
  readonly segs: Seg[] = [];

  /** `ground` = nakreslený terén bez zářezu */
  constructor(private readonly cut: FunicularCut, ground: (x: number, z: number) => number) {
    const start = this.start(), under = (s: number) => { const [x] = this.xz(s, 0); return x > BRIDGE[0] && x < BRIDGE[1]; };
    const crown = (s: number, side: number): number => {
      const y = Math.max(...[CUT_WALL, CUT_HALF, OUTER + 0.05].map((u) => ground(...this.xz(s, side * u)))) + CROWN * Math.min(1, 0.2 + (CUT_END - s) / 5);
      return under(s) ? Math.min(y, FOOTBRIDGE_SOFFIT - 0.02) : y;
    };
    // řezy: po třech metrech a těsně u obou hran lávky
    const [bx0] = this.xz(0, 0), edges = BRIDGE.flatMap((x) => { const s = bx0 - x; return [s - 0.06, s + 0.06]; });
    const S = [...new Set([start, ...edges, CUT_END, ...Array.from({ length: Math.floor((CUT_END - start) / STEP) }, (_, i) => start + (i + 1) * STEP)])].filter((s) => s <= CUT_END).sort((a, b) => a - b);
    for (const side of [1, -1] as const) {
      const face = side * (CUT_WALL - LIP), out = side * OUTER;
      for (let i = 1; i < S.length; i++) {
        const a = S[i - 1], b = S[i], ya = crown(a, side), yb = crown(b, side), P = (s: number, u: number, y: number): V => { const [x, z] = this.xz(s, u); return [x, y, z]; }, foot = (s: number) => cut.floor(s) - 0.35;
        const inn = this.across(a, -side), up: V = [0, 1, 0];
        this.quad(this.brick, [P(a, side * CUT_WALL, foot(a)), P(b, side * CUT_WALL, foot(b)), P(b, side * CUT_WALL, yb - 0.25), P(a, side * CUT_WALL, ya - 0.25)], inn, BRICK, [[a, ya - foot(a)], [b, yb - foot(b)], [b, 0.25], [a, 0.25]]);
        this.quad(this.brick, [P(a, face, ya - 0.25), P(b, face, yb - 0.25), P(b, face, yb), P(a, face, ya)], inn, BRICK, [[a, 0.249], [b, 0.249], [b, 0], [a, 0]]);
        this.quad(this.brick, [P(a, face, ya), P(b, face, yb), P(b, out, yb), P(a, out, ya)], up, BRICK, [[a, 0], [b, 0], [b, -0.72], [a, -0.72]]);
        const back = (s: number) => ground(...this.xz(s, out)) - 0.2;
        this.quad(this.brick, [P(a, out, Math.min(back(a), ya)), P(b, out, Math.min(back(b), yb)), P(b, out, yb), P(a, out, ya)], this.across(a, side), BRICK, [[a, 0.24], [b, 0.24], [b, 0], [a, 0]]);
        // žlab mezi deskou a zdí
        this.quad(this.rest, [P(a, side * (SLAB_HALF - 0.05), cut.floor(a) - 0.04), P(b, side * (SLAB_HALF - 0.05), cut.floor(b) - 0.04), P(b, side * CUT_WALL, cut.floor(b) - 0.04), P(a, side * CUT_WALL, cut.floor(a) - 0.04)], up, GUTTER);
        this.seg(a, b, side * CUT_WALL, Math.min(cut.floor(a), cut.floor(b)) - 0.5, Math.max(ya, yb), -7102);
      }
      this.fence(side, S[0], bridgeAt(bx0, 1), crown); this.fence(side, bridgeAt(bx0, 0), CUT_END, crown);
      // konec zdi u trati
      const y = crown(CUT_END, side), f = cut.floor(CUT_END) - 0.3, at = (u: number, h: number): V => { const [x, z] = this.xz(CUT_END, side * u); return [x, h, z]; }, [x0, z0] = this.xz(CUT_END, 0), [x1, z1] = this.xz(CUT_END + 1, 0);
      this.quad(this.brick, [at(CUT_WALL - LIP, f), at(OUTER, f), at(OUTER, y), at(CUT_WALL - LIP, y)], [x1 - x0, 0, z1 - z0], BRICK, [[0, 0.24], [0.72, 0.24], [0.72, 0], [0, 0]]);
    }
    // čelo výřezu nahoře: terén tam začíná o decimetr výš než dno žlabu
    const [x0, z0] = this.xz(CUT_END, 0), [x1, z1] = this.xz(CUT_END - 1, 0), edge = (u: number, low: boolean): V => { const [x, z] = this.xz(CUT_END, u); return [x, low ? cut.floor(CUT_END) - 0.3 : Math.max(ground(x, z), cut.floor(CUT_END)) + 0.01, z]; };
    for (const [a, b] of [[-CUT_HALF, 0], [0, CUT_HALF]]) this.quad(this.rest, [edge(a, true), edge(b, true), edge(b, false), edge(a, false)], [x1 - x0, 0, z1 - z0], GUTTER);
  }

  /** zdi začínají v čele stanice */
  private start(): number { return this.cut.at(this.cut.pose.x, this.cut.pose.z).s - UJEZD_HALL[0] + 0.05; }
  private xz(s: number, u: number): [number, number] { const [x, z, h] = this.cut.sample(s); return [x + Math.cos(h) * u, z - Math.sin(h) * u]; }
  private across(s: number, side: number): V { const [, , h] = this.cut.sample(s); return [Math.cos(h) * side, 0, -Math.sin(h) * side]; }
  private seg(a: number, b: number, u: number, base: number, top: number, id: number): void {
    const [ax, az] = this.xz(a, u), [bx, bz] = this.xz(b, u);
    this.segs.push({ ax, az, bx, bz, base, top, id });
  }

  /** drátěný plot na koruně od `a` do `b` */
  private fence(side: 1 | -1, a: number, b: number, crown: (s: number, side: number) => number): void {
    const n = Math.max(1, Math.round((b - a) / POST)), u = side * (OUTER - 0.12), y = (s: number) => crown(Math.min(CUT_END, Math.max(a + 0.07, Math.min(b - 0.07, s))), side);
    const P = (s: number, d: number, h: number): V => { const [x, z] = this.xz(s, u + d); return [x, h, z]; };
    for (let i = 0; i <= n; i++) {
      const s = a + 0.05 + (b - a - 0.1) * i / n, h = y(s), w = 0.025;
      for (const k of [1, -1] as const) {
        this.quad(this.rest, [P(s - w, k * w, h - 0.05), P(s + w, k * w, h - 0.05), P(s + w, k * w, h + FENCE), P(s - w, k * w, h + FENCE)], this.across(s, k), IRON);
        const [x0, z0] = this.xz(s, 0), [x1, z1] = this.xz(s + k, 0);
        this.quad(this.rest, [P(s + k * w, -w, h - 0.05), P(s + k * w, w, h - 0.05), P(s + k * w, w, h + FENCE), P(s + k * w, -w, h + FENCE)], [x1 - x0, 0, z1 - z0], IRON);
      }
      if (!i) continue;
      const q = a + 0.05 + (b - a - 0.1) * (i - 1) / n, g = y(q);
      for (const t of [0.06, 0.3, 0.55, 0.8, FENCE - 0.05]) for (const k of [1, -1] as const) {
        const r = t > 1 ? 0.018 : 0.006;
        this.quad(this.rest, [P(q, k * 0.004, g + t - r), P(s, k * 0.004, h + t - r), P(s, k * 0.004, h + t + r), P(q, k * 0.004, g + t + r)], this.across(s, k), IRON);
      }
      this.seg(q, s, u, Math.min(g, h) - 1.5, Math.max(g, h) + FENCE, -7103);
    }
  }

  private quad(to: Part, V4: readonly [V, V, V, V], n: V, color: THREE.Color, uv?: readonly (readonly [number, number])[]): void {
    const [A, B, C] = V4, e = [0, 1, 2].map((k) => B[k] - A[k]), f = [0, 1, 2].map((k) => C[k] - A[k]);
    const facing = (e[1] * f[2] - e[2] * f[1]) * n[0] + (e[2] * f[0] - e[0] * f[2]) * n[1] + (e[0] * f[1] - e[1] * f[0]) * n[2];
    for (const i of facing > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) {
      to.position.push(...V4[i]); to.normal.push(...n); to.color.push(color.r, color.g, color.b);
      if (uv) to.uv.push(...uv[i]);
    }
  }
}
/** staničení hrany lávky; osa tu jde přesně proti x */
function bridgeAt(x0: number, edge: 0 | 1): number { return x0 - BRIDGE[edge]; }

/** barva cihel ve fragmentu; `vBrick` = metry podél zdi a metry pod korunou */
export const BRICK_GLSL = `{
    bool soldier = vBrick.y < 0.25;
    vec2 size = soldier ? vec2(0.077, 0.25) : vec2(0.25, 0.077), q = vBrick / size;
    if (!soldier) q.x += 0.5 * mod(floor(q.y), 2.0);
    vec2 cell = floor(q), w = fwidth(vBrick) / size, d = abs(fract(q) - 0.5), joint = vec2(0.5) - 0.0055 / size;
    float far = smoothstep(0.25, 0.9, max(w.x, w.y)), tone = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
    float seam = max(smoothstep(joint.x - w.x, joint.x + w.x, d.x), smoothstep(joint.y - w.y, joint.y + w.y, d.y));
    diffuseColor.rgb *= mix(0.78 + 0.44 * tone, 1.0, far);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.33, 0.29), mix(seam, 0.17, far) * 0.8);
  }`;
/** režné zdivo: vazba po půl cihle, světlé spáry a nestejný odstín, koruna z cihel na výšku; z dálky splyne do jedné barvy */
export function brickWall(m: THREE.Material): void {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => {
    before.call(m, sh, r);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vBrick;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBrick = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vBrick;').replace('#include <color_fragment>', `#include <color_fragment>
  ${BRICK_GLSL}`);
  };
  m.customProgramCacheKey = () => key + '|brick';
}
