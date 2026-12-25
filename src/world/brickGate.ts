// Cihelná brána na Vyšehradě s přilehlou hradbou v nízké až vysoké úrovni (rozměry brickGatePlan.ts, Ultra ultra/landmarks/brickGate.ts).
// Terén pod ní sníží fitBrickGateTerrain; korunu hradby a svahy vedle tělesa kreslí model a do kolizí je předá `crownAt`.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { quads } from './nationalTheatre';
import { BANK_END, GATE as G, WALL as W, WALL_LINE, crestAt, crestPath, gateFloor, wallX } from './brickGatePlan';

const brick = '#a07c68', old = '#957160', pale = '#a48e7a', red = '#a2705f', redStone = '#9b766c', stone = '#b9a67d', band = '#938c7e', roll = '#8c8472', cobble = '#837c72', grass = '#6c8142', path = '#c4b9a6', hole = '#25221f', iron = '#33363a', gateWood = '#2f3133';
type Hole = [z: number, w: number, y0: number, spring: number, crown: number];

const slab = (k: TowerKit, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, c: string) => k.box((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, y0, y1, c);
/** stěna kolmá k ose průjezdu s obloukovými otvory, vytažená z x0 do x1 */
function pierced(k: TowerKit, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, holes: Hole[], c: string): void {
  const s = new THREE.Shape([[-z1, y0], [-z0, y0], [-z0, y1], [-z1, y1]].map(([a, b]) => new THREE.Vector2(a, b))), n = k.lod > 1 ? 2 : k.lod ? 4 : 8;
  for (const [z, w, b, spring, crown] of holes) {
    const h = new THREE.Path().moveTo(-z - w / 2, Math.max(b, y0 + 0.01)).lineTo(-z + w / 2, Math.max(b, y0 + 0.01)).lineTo(-z + w / 2, spring);
    if (crown > spring) for (let i = 1; i < n; i++) { const f = Math.PI * i / n; h.lineTo(-z + w / 2 * Math.cos(f), spring + (crown - spring) * Math.sin(f)); }
    h.lineTo(-z - w / 2, spring); s.holes.push(h);
  }
  k.add(new THREE.ExtrudeGeometry(s, { depth: x1 - x0, bevelEnabled: false }).rotateY(Math.PI / 2).translate(x0, 0, 0), c);
}
/** kamenný oblouk kolem otvoru na vnitřním líci */
function ring(k: TowerKit, x: number, z: number, w: number, y0: number, spring: number, crown: number, t: number, c: string): void {
  const n = 8, p = (r: number, i: number): [number, number] => [(w / 2 + r) * Math.cos(Math.PI * i / n), spring + (crown - spring + r) * Math.sin(Math.PI * i / n)], q: number[][] = [];
  const face = (a: [number, number], b: [number, number], d: [number, number], e: [number, number]) => q.push([x, a[1], z + a[0], x, b[1], z + b[0], x, d[1], z + d[0], x, e[1], z + e[0]]);
  for (let i = 0; i < n; i++) face(p(0, i), p(t, i), p(t, i + 1), p(0, i + 1));
  for (const e of [1, -1]) { const a: [number, number][] = [[e * w / 2, y0], [e * (w / 2 + t), y0], [e * (w / 2 + t), spring], [e * w / 2, spring]]; face(...(e > 0 ? a : a.reverse()) as [[number, number], [number, number], [number, number], [number, number]]); }
  quads(k, q, c);
}

/** průřezy hradby po obou stranách výklenku portálu */
function stations(from: number, to: number, step: number): number[] {
  const n = Math.max(1, Math.round((to - from) / step));
  return Array.from({ length: n + 1 }, (_, i) => from + (to - from) * i / n);
}
function rampart(k: TowerKit, from: number, to: number): void {
  const zs = stations(from, to, k.lod > 1 ? 50 : 20), face = (y: number) => W.batter * (W.cordon - y) / W.cordon;
  const strip = (y0: number, o0: number, y1: number, o1: number, c: string) => quads(k, zs.slice(1).map((b, i) => { const a = zs[i]; return [wallX(a) + o0, y0, a, wallX(a) + o1, y1, a, wallX(b) + o1, y1, b, wallX(b) + o0, y0, b]; }), c);
  const [b0, b1] = W.band;
  const o = k.lod < 2 ? 0.07 : 0;
  strip(W.foot, face(W.foot), b0, face(b0), pale); strip(b0, face(b0) + o, b1, face(b1) + o, band); strip(b1, face(b1), W.cordon, 0, old);
  if (o) { strip(b0, face(b0) - 0.02, b0, face(b0) + o, band); strip(b1, face(b1) + o, b1, face(b1) - 0.02, band); }
  if (k.lod < 2) { strip(W.cordon - 0.3, 0.05, W.cordon - 0.15, 0.22, roll); strip(W.cordon - 0.15, 0.22, W.cordon, 0.05, roll); }
  strip(W.cordon, 0, W.parapet, -0.05, brick); strip(W.parapet, -0.05, W.parapet, -0.6, roll); strip(W.parapet, -0.6, W.crest - 0.3, -0.6, brick);
  // čela u výklenku a na nárožích
  for (const [z, e] of [[from, -1], [to, 1]]) {
    const x = wallX(z), q = [x + face(W.foot) + 0.07, W.foot, z, x + 0.07, W.cordon, z, x, W.parapet, z, x - 2.4, W.parapet, z, x - 2.4, W.foot, z];
    const v = [0, 1, 2, 3, 4].map((i) => q.slice(i * 3, i * 3 + 3)), l = e > 0 ? v : v.reverse();
    quads(k, [[...l[0], ...l[1], ...l[2], ...l[3]], [...l[0], ...l[3], ...l[4], ...l[4]]], old);
  }
  // kolize: líc ve výšce chodce a parapet
  const ws = stations(from, to, 20);
  for (let i = 1; i < ws.length; i++) { const a = ws[i - 1], b = ws[i], xa = wallX(a), xb = wallX(b); k.wall([xa + W.batter * 0.8, a, xb + W.batter * 0.8, b, xb - 0.6, b, xa - 0.6, a], W.parapet); }
}

/** travnatá koruna, svahy vedle tělesa a cesta po koruně jako čtyřúhelníky (sdílí je Ultra) */
export function crestQuads(lod: number): { grass: number[][]; path: number[][] } {
  const zmin = WALL_LINE[0][0] + 0.01, zmax = WALL_LINE[WALL_LINE.length - 1][0] - 0.01, far = lod > 1, step = lod < 0 ? 8 : 20, lawn: number[][] = [], walk: number[][] = [];
  const strip = (zs: number[], ss: number[]) => {
    const at = (z: number, s: number) => { const x = Math.max(wallX(z) - s, Math.abs(z) < BANK_END ? G.xi : -Infinity); return [x, crestAt(x, z) ?? W.crest, z]; };
    for (let i = 1; i < zs.length; i++) for (let j = 1; j < ss.length; j++) lawn.push([...at(zs[i - 1], ss[j - 1]), ...at(zs[i - 1], ss[j]), ...at(zs[i], ss[j]), ...at(zs[i], ss[j - 1])]);
  };
  const side = far ? [0.5, W.flat, W.slope - 0.01] : [0.5, 4, W.flat, W.slope - 0.01], deep = far ? [0.5, W.slope, 23] : [0.5, W.flat, 11.2, W.slope, 17.5, 23];
  for (const e of [-1, 1]) {
    const zs = stations(BANK_END, e > 0 ? zmax : -zmin, far ? 90 : step).map((z) => e * z), near = [G.hz + 0.001, G.wing, BANK_END - 0.001].map((z) => e * z);
    strip(e > 0 ? zs : zs.reverse(), side); strip(e > 0 ? near : near.reverse(), deep);
  }
  const xf = wallX(0) - 1.7, xb = G.xi + 0.75; lawn.push([xf, G.deck, -G.hz, xb, G.deck, -G.hz, xb, G.deck, G.hz, xf, G.deck, G.hz]);
  if (far) return { grass: lawn, path: walk };
  const zs = [...stations(zmin, -BANK_END, step), -G.wing, -G.hz, G.hz, G.wing, ...stations(BANK_END, zmax, step)];
  const at = (z: number, o: number) => { const x = crestPath(z) + o; return [x, Math.max(crestAt(x, z) ?? W.crest, Math.abs(z) < G.wing ? G.deck : 0) + 0.05, z]; };
  for (let i = 1; i < zs.length; i++) walk.push([...at(zs[i - 1], 1.25), ...at(zs[i - 1], -1.25), ...at(zs[i], -1.25), ...at(zs[i], 1.25)]);
  return { grass: lawn, path: walk };
}

export function brickGate(k: TowerKit): void {
  const { xi, xo, hz, wing, arch, door, portal: p } = G, u = -k.under, near = k.lod === 0, mid = k.lod < 2, F = G.floorIn;
  // vnitřní líc: cihelné těleso s křídly
  const doors = (h: number, y0: number): Hole[] => mid ? [-1, 1].map((e): Hole => [e * door.z, door.w, u, y0 + h, y0 + h]) : [];
  const inner: Hole[] = [[0, arch.w, u, F + arch.crownIn - arch.w / 2, F + arch.crownIn], ...doors(door.hIn, F)];
  if (near) {
    for (const z of G.upper.z) inner.push([z, G.upper.w, F + G.upper.sill, F + G.upper.crown - 0.6, F + G.upper.crown]);
    for (const z of G.lower.z) inner.push([z, G.lower.w, F + G.lower.sill, F + G.lower.top, F + G.lower.top]);
  }
  pierced(k, xi, xi + 0.8, -hz, hz, u, G.deck - 0.45, inner, brick);
  // těleso s klenutým průjezdem a průchody
  pierced(k, xi + 0.8, xo - 0.9, -hz, hz, u, G.deck - 0.2, [[0, arch.w + 0.5, u, F + 2.6, F + 4.3], ...doors(door.hIn + 0.2, F)], old);
  if (near) {
    for (const [zs, w, y0, y1] of [[G.upper.z, G.upper.w, G.upper.sill, G.upper.crown], [G.lower.z, G.lower.w, G.lower.sill, G.lower.top]] as [readonly number[], number, number, number][]) for (const z of zs) {
      quads(k, [[xi + 0.77, F + y0, z - w / 2, xi + 0.77, F + y0, z + w / 2, xi + 0.77, F + y1, z + w / 2, xi + 0.77, F + y1, z - w / 2]], hole);
      slab(k, xi + 0.55, xi + 0.72, z - 0.1, z + 0.1, F + y0, F + y1, w > 2 ? stone : iron);
    }
    for (const z of G.lower.z) { const o = G.lower; slab(k, xi - 0.05, xi, z - o.w / 2 - 0.2, z + o.w / 2 + 0.2, F + o.top, F + o.top + 0.22, stone); slab(k, xi - 0.05, xi, z - o.w / 2 - 0.2, z + o.w / 2 + 0.2, F + o.sill - 0.22, F + o.sill, stone); }
    for (const e of [-1, 1]) { const o = door; for (const s of [-1, 1]) slab(k, xi - 0.08, xi, e * o.z + s * (o.w / 2 + 0.2) - 0.2, e * o.z + s * (o.w / 2 + 0.2) + 0.2, F - 0.4, F + o.hIn, stone); slab(k, xi - 0.08, xi, e * o.z - 1.1, e * o.z + 1.1, F + o.hIn, F + o.hIn + 0.42, stone); }
    for (const z of G.spouts) slab(k, xi - 0.55, xi, z - 0.17, z + 0.17, F + 7.75, F + 8.05, stone);
  }
  if (mid) ring(k, xi - 0.06, 0, arch.w, F - 0.3, F + arch.crownIn - arch.w / 2, F + arch.crownIn, 0.55, stone);
  // křídla vnitřního líce
  for (const e of [-1, 1]) {
    const z0 = e > 0 ? hz : -wing, z1 = e > 0 ? wing : -hz;
    pierced(k, xi, xi + 0.8, z0, z1, u, G.wingTop - 0.3, [], brick); slab(k, xi - 0.18, xi + 0.8, z0, z1, G.wingTop - 0.3, G.wingTop, stone);
    slab(k, xi + 0.8, xi + 8, e * hz - 0.02, e * hz + 0.02, G.wingTop - 1, G.deck - 0.3, brick);
    k.wall([xi, z0, xi + 0.8, z0, xi + 0.8, z1, xi, z1], G.wingTop - 0.1);
    // plné části tělesa mezi průjezdem a průchody
    const a = arch.w / 2, b = door.z - door.w / 2, c = door.z + door.w / 2;
    for (const [q, r] of [[a, b], [c, hz]]) k.wall([xi, e * q, xo, e * q, xo, e * r, xi, e * r], G.deck);
  }
  if (near) slab(k, xi - 0.02, xi, G.wingWindow - 0.5, G.wingWindow + 0.5, F + 0.65, F + 2.3, hole);
  // kamenná římsa a zábradlí
  slab(k, xi - 0.3, xi + 0.8, -hz - 0.25, hz + 0.25, G.deck - 0.45, G.deck + 0.02, stone);
  for (const e of [-1, 1]) slab(k, xi + 0.8, -1.5, e * hz - 0.25, e * hz + 0.25, G.deck - 0.45, G.deck + 0.02, stone);
  if (near) {
    for (const y of [0.55, 1.05]) { slab(k, xi + 0.35, xi + 0.39, -hz, hz, G.deck + y - 0.02, G.deck + y + 0.02, iron); for (const e of [-1, 1]) slab(k, xi + 0.35, -1.5, e * hz - 0.02, e * hz + 0.02, G.deck + y - 0.02, G.deck + y + 0.02, iron); }
    for (let i = 0; i <= 8; i++) slab(k, xi + 0.35, xi + 0.39, -hz + i * hz / 4 - 0.02, -hz + i * hz / 4 + 0.02, G.deck, G.deck + 1.05, iron);
  }
  // vnější portál ve výklenku hradby
  const xf = xo, main: Hole = [0, arch.w, u, arch.crownOut - arch.w / 2, arch.crownOut];
  pierced(k, xo - 0.9, xf, -p.half, p.half, u, p.cornice, [main, ...doors(door.hOut, 0)], red);
  if (p.notch > p.half) for (const e of [-1, 1]) slab(k, xo - 0.9, xf - 0.25, e > 0 ? p.half : -p.notch - 1.2, e > 0 ? p.notch + 1.2 : -p.half, u, p.attic, old);
  slab(k, xo - 0.9, xf + 0.75, -p.half - 0.55, p.half + 0.55, p.cornice, p.corniceTop, redStone);
  slab(k, xo - 0.9, xf + 0.05, -p.half, p.half, p.corniceTop, p.attic, brick); 
  if (mid) {
    slab(k, xo - 0.95, xf + 0.2, -p.half - 0.1, p.half + 0.1, p.attic - 0.25, p.attic, redStone);
    for (const e of [-1, 1]) for (const [a, b] of p.pilasters) {
      const z0 = e > 0 ? a : -b, z1 = e > 0 ? b : -a;
      slab(k, xf, xf + 0.3, z0, z1, p.plinth, p.cornice, red); slab(k, xf, xf + 0.42, z0 - 0.06, z1 + 0.06, u, p.plinth, redStone); slab(k, xf, xf + 0.44, z0 - 0.1, z1 + 0.1, p.cap - 0.35, p.cap, redStone);
      if (near) { for (let y = p.plinth + 1.1; y < p.cap - 0.5; y += 1.15) slab(k, xf + 0.29, xf + 0.32, z0, z1, y - 0.03, y + 0.03, old); slab(k, xf + 0.05, xf + 0.17, z0, z1, p.corniceTop, p.attic - 0.25, brick); }
    }
  }
  // dřevěná výplň oblouku; křídla vrat jsou otevřená
  if (near) {
    pierced(k, xf - 0.7, xf - 0.6, -arch.w / 2, arch.w / 2, arch.crownOut - arch.w / 2 - 0.25, arch.crownOut - 0.35, [], gateWood);
    for (const e of [-1, 1]) slab(k, xf - 2.3, xf - 0.8, e * (arch.w / 2 + 0.08) - 0.05, e * (arch.w / 2 + 0.08) + 0.05, 0.1, arch.crownOut - arch.w / 2 - 0.3, gateWood);
    slab(k, wallX(9.5) + 0.7, wallX(9.5) + 0.85, 8.6, 9.9, 5.5, 6.3, hole);
  }
  // dlažba průjezdu a průchodů
  const w = mid ? door.z + door.w / 2 : arch.w / 2;
  quads(k, [[xo + 0.6, 0.02, -w, xi - 0.3, F + 0.02, -w, xi - 0.3, F + 0.02, w, xo + 0.6, 0.02, w]], cobble);
  rampart(k, WALL_LINE[0][0], -p.notch); rampart(k, p.notch, WALL_LINE[WALL_LINE.length - 1][0]);
  const top = crestQuads(k.lod); quads(k, top.grass, grass); if (top.path.length) quads(k, top.path, path);
  k.floorAt = (x, z) => (Math.abs(z) <= w && x > xi - 0.3 && x < xo + 0.6 ? gateFloor(x) + 0.02 : undefined);
  k.reach = 115;
  k.crownAt = (x, z, y) => { const c = crestAt(x, z); return c === undefined || (Math.abs(z) <= hz && y < c - 1.2) ? undefined : c; };
}
