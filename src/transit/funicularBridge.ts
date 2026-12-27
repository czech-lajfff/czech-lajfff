// Most trati lanovky nad svahem u Nebozízku (OSM 377656136, trámový): podhled, opěra, pilíře a tmavé zábradlí se svislými pruty po
// obou stranách podle fotografií z října 2026 (docs/FUNICULAR.md); starší zelené s drátěnou výplní při obnově zmizelo. Desku a schodiště
// kreslí trackBed. Trať je tu přímka, madla proto vedou v dlouhých kusech. Poloha a rozměry pilířů jsou odhad.
import * as THREE from 'three';
import { petrinAt, petrinAxis, petrinPoint } from '../world/petrinCut';
import { petrinLine } from '../data/petrinHeights';
import type { Seg } from '../world/Collision';
import { BRIDGE, DECK, DECK_TOP } from './funicularProfile';
import { SLAB_HALF } from './funicularTrack';

type V = readonly [number, number, number];
/** staničení pilířů, mimo cesty 1234073358 (302 m) a 8111324 (312 m) */
export const BRIDGE_PIERS = [319, 334, 349] as const;
const PIER = { along: 0.6, half: 1.7 } as const, POST_GAP = 2.4, POST = 0.06, RAIL_H = 1.05, STEP = 3;
/** rozteč a šířka svislých prutů: řidší než ve skutečnosti, aby se most vešel do rozpočtu */
const BAR_GAP = 0.68, BAR = 0.03, BAR_FOOT = 0.1;
/** nižší místo pod mostem je pro chůzi zavřené: nejvyšší postava má 1,95 m a k tomu čepici */
export const HEADROOM = 2;
/** Světle šedý beton. Odraz od země je teplý, svislé plochy a hlavně podhled proto mají chladnější odstín, jinak by vyšly hnědé. */
export const CONCRETE_SIDE = '#adb1b6', CONCRETE_UNDER = '#9cadcb';
const CONCRETE = new THREE.Color(CONCRETE_SIDE), UNDER = new THREE.Color(CONCRETE_UNDER), STEEL = new THREE.Color('#33383b');

export class FunicularBridge {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly segs: Seg[] = [];

  /** `platform` = úsek trati, kde místo levého zábradlí stojí nástupiště */
  constructor(private readonly terrain: (x: number, z: number) => number, platform: readonly [number, number]) {
    const [from, to] = BRIDGE, H = SLAB_HALF;
    for (let s = from; s < to - 1e-6; s += STEP) {
      const q = Math.min(s + STEP, to), y = (v: number) => petrinLine(v) + DECK_TOP - DECK;
      this.quad([s, y(s), -H], [q, y(q), -H], [q, y(q), H], [s, y(s), H], [0, -1, 0], UNDER);
    }
    // líc dolní opěry
    const low = petrinLine(from) + DECK_TOP - DECK, foot = (s: number, u: number) => this.ground(s, u) - 0.3;
    this.quad([from, foot(from, -H), -H], [from, foot(from, H), H], [from, low + DECK, H], [from, low + DECK, -H], [1, 0, 0], CONCRETE);
    for (const s of BRIDGE_PIERS) this.pier(s);
    this.lowSpots();
    const start = platform[0] - 6;
    for (const side of [-1, 1] as const) for (const [a, b] of side < 0 ? [[start, to]] : [[start, platform[0]], [platform[1], to]]) this.railing(a, b, side * (H - 0.06));
  }

  private ground(s: number, u: number): number { return this.terrain(...petrinPoint(s, petrinAxis(s) + u)); }

  /** Svah pod mostem je na levé straně blízko desky. Neviditelná hranice obejde místa, kde by hlava prošla betonem; kameru nezastaví. */
  private lowSpots(): void {
    const [from, to] = BRIDGE, H = SLAB_HALF, n = Math.round((to - from) / 0.5), soffit = (s: number) => petrinLine(s) + DECK_TOP - DECK;
    // nejmenší vzdálenost od osy, od které je místo k okraji desky nízké
    const edge = Array.from({ length: n + 1 }, (_, i) => { const s = from + (to - from) * i / n; let u = H; while (u > -H && soffit(s) - this.ground(s, u) < HEADROOM) u -= 0.05; return { s, u }; });
    const wall = (a: { s: number; u: number }, b: { s: number; u: number }): void => {
      const [ax, az] = petrinPoint(a.s, petrinAxis(a.s) + a.u), [bx, bz] = petrinPoint(b.s, petrinAxis(b.s) + b.u);
      this.segs.push({ ax, az, bx, bz, base: this.ground(a.s, a.u) - 0.5, endBase: this.ground(b.s, b.u) - 0.5, top: soffit(a.s), topB: soffit(b.s), id: -7105, deckGuard: true });
    };
    for (let i = 1; i <= n; i++) {
      const a = edge[i - 1], b = edge[i];
      if (a.u >= H && b.u >= H) continue;
      wall(a, b); wall({ s: a.s, u: H }, { s: b.s, u: H });
    }
  }

  private pier(s: number): void {
    const { along, half } = PIER, a = s - along / 2, b = s + along / 2, top = (v: number) => petrinLine(v) + DECK_TOP - DECK + 0.02;
    const y = Math.min(...[a, b].flatMap((v) => [-half, half].map((u) => this.ground(v, u)))) - 0.3;
    for (const [v, n] of [[a, -1], [b, 1]] as const) this.quad([v, y, -half], [v, y, half], [v, top(v), half], [v, top(v), -half], [n, 0, 0], CONCRETE);
    for (const u of [-half, half]) this.quad([a, y, u], [b, y, u], [b, top(b), u], [a, top(a), u], [0, 0, Math.sign(u)], CONCRETE);
    const corners = [[a, -half], [a, half], [b, half], [b, -half]].map(([v, u]) => petrinPoint(v, petrinAxis(v) + u));
    corners.forEach(([ax, az], i) => { const [bx, bz] = corners[(i + 1) % 4]; this.segs.push({ ax, az, bx, bz, base: y, top: top(a), id: -7105 }); });
  }

  private railing(from: number, to: number, u: number): void {
    const deck = (s: number) => petrinLine(s) + DECK_TOP, n = Math.max(1, Math.round((to - from) / POST_GAP)), r = POST / 2;
    for (let i = 0; i <= n; i++) {
      const s = from + (to - from) * i / n, y = deck(s) - 0.1, t = deck(s) + RAIL_H;
      for (const [v, m] of [[s - r, -1], [s + r, 1]] as const) this.quad([v, y, u - r], [v, y, u + r], [v, t, u + r], [v, t, u - r], [m, 0, 0], STEEL);
      for (const m of [-1, 1] as const) this.quad([s - r, y, u + m * r], [s + r, y, u + m * r], [s + r, t, u + m * r], [s - r, t, u + m * r], [0, 0, m], STEEL);
    }
    const bars = Math.floor((to - from) / BAR_GAP);
    for (let i = 1; i < bars; i++) {
      const s = from + (to - from) * i / bars, a = s - BAR / 2, b = s + BAR / 2;
      for (const m of [-1, 1] as const) this.quad([a, deck(a) + BAR_FOOT, u + m * 0.008], [b, deck(b) + BAR_FOOT, u + m * 0.008], [b, deck(b) + RAIL_H - 0.04, u + m * 0.008], [a, deck(a) + RAIL_H - 0.04, u + m * 0.008], [0, 0, m], STEEL);
    }
    // osa se na mostě stáčí o metr a půl, madlo a spodní lišta se proto lámou po šesti metrech
    const parts = Math.ceil((to - from) / 9);
    for (let i = 0; i < parts; i++) {
      const a = from + (to - from) * i / parts, b = from + (to - from) * (i + 1) / parts, A = deck(a), B = deck(b);
      for (const m of [-1, 1] as const) {
        this.quad([a, A + RAIL_H - 0.05, u + m * 0.04], [b, B + RAIL_H - 0.05, u + m * 0.04], [b, B + RAIL_H, u + m * 0.04], [a, A + RAIL_H, u + m * 0.04], [0, 0, m], STEEL);
        this.quad([a, A + BAR_FOOT - 0.02, u + m * 0.012], [b, B + BAR_FOOT - 0.02, u + m * 0.012], [b, B + BAR_FOOT + 0.02, u + m * 0.012], [a, A + BAR_FOOT + 0.02, u + m * 0.012], [0, 0, m], STEEL);
      }
      this.quad([a, A + RAIL_H, u - 0.04], [b, B + RAIL_H, u - 0.04], [b, B + RAIL_H, u + 0.04], [a, A + RAIL_H, u + 0.04], [0, 1, 0], STEEL);
      const [ax, az] = petrinPoint(a, petrinAxis(a) + u), [bx, bz] = petrinPoint(b, petrinAxis(b) + u);
      // v opěře a nad terénem sahá kolize k desce, pod most nikoho nezastaví
      this.segs.push({ ax, az, bx, bz, base: A - 0.1, endBase: B - 0.1, top: A + RAIL_H, topB: B + RAIL_H, id: -7105 });
    }
  }

  /** čtyřúhelník v osách trati (s, y, u); normála ve stejných osách */
  private quad(p: V, q: V, r: V, t: V, n: V, color: THREE.Color): void {
    const P = [p, q, r, t].map(([s, y, u]): V => { const [x, z] = petrinPoint(s, petrinAxis(s) + u); return [x, y, z]; });
    const [ox, oz] = petrinPoint(p[0], 0), [sx, sz] = petrinPoint(p[0] + 1, 0), [ux, uz] = petrinPoint(p[0], 1);
    const N = [(sx - ox) * n[0] + (ux - ox) * n[2], n[1], (sz - oz) * n[0] + (uz - oz) * n[2]];
    const e = [0, 1, 2].map((i) => P[1][i] - P[0][i]), f = [0, 1, 2].map((i) => P[2][i] - P[0][i]);
    const facing = (e[1] * f[2] - e[2] * f[1]) * N[0] + (e[2] * f[0] - e[0] * f[2]) * N[1] + (e[0] * f[1] - e[1] * f[0]) * N[2];
    for (const i of facing > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { this.position.push(...P[i]); this.normal.push(N[0], N[1], N[2]); this.color.push(color.r, color.g, color.b); }
  }
}

/** okolí mostu a nástupiště pro paprsek kamery [x0, z0, x1, z1] */
export function bridgeArea(): [number, number, number, number] {
  const P = [BRIDGE[0] - 12, BRIDGE[1]].flatMap((s) => [-6, 6].map((u) => petrinPoint(s, u)));
  return [Math.min(...P.map((p) => p[0])), Math.min(...P.map((p) => p[1])), Math.max(...P.map((p) => p[0])), Math.max(...P.map((p) => p[1]))];
}
/** úsek trati vedle nástupiště od jeho dolního k hornímu konci */
export function platformSpan(ends: readonly (readonly [number, number])[]): [number, number] {
  const s = ends.map(([x, z]) => petrinAt(x, z).s);
  return [Math.min(...s), Math.max(...s)];
}
