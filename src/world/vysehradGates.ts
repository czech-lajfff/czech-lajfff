// Leopoldova a Táborská brána na Vyšehradě v nízké až vysoké úrovni (rozměry vysehradGatesPlan.ts, Ultra ultra/landmarks/vysehradGates.ts).
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { bar, quads } from './nationalTheatre';
import { crown, ends, lawn, offset, walkQuads, type Rampart, type XZ } from './rampart';
import { LEO, LEO_RAMPARTS, LEO_WALKS, TAB, TAB_RAMPARTS, TAB_WALKS, type Arch } from './vysehradGatesPlan';

const stone = '#a09378', trim = '#aea083', dark = '#5d5648', brick = '#86695b', roll = '#5f594f', plaster = '#cfc9ba', ashlar = '#81715a', tile = '#a5543a', cap = '#7b5a49', hole = '#2a2927', wood = '#302e2c', turf = '#6c8142', path = '#c4b9a6';
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const wallRect = (k: TowerKit, x0: number, x1: number, z0: number, z1: number, top: number) => k.wall([x0, z0, x1, z0, x1, z1, x0, z1], top);

/** stěna příčná k ose x s otvory (z podél, y nahoru), vytažená z x0 do x1 včetně ostění otvorů */
function pierced(k: TowerKit, x0: number, x1: number, outline: [number, number][], arches: [number, Arch][], colour: string): void {
  const s = new THREE.Shape(), n = k.lod > 1 ? 2 : k.lod ? 3 : 6;
  outline.forEach(([z, y], i) => (i ? s.lineTo(-z, y) : s.moveTo(-z, y)));
  for (const [z, a] of arches) {
    const h = new THREE.Path().moveTo(-z - a.w / 2, -k.under + 0.01).lineTo(-z + a.w / 2, -k.under + 0.01);
    if (a.crown > a.spring) for (let i = 0; i <= n; i++) { const f = Math.PI * i / n; h.lineTo(-z + a.w / 2 * Math.cos(f), a.spring + (a.crown - a.spring) * Math.sin(f)); } else h.lineTo(-z + a.w / 2, a.crown).lineTo(-z - a.w / 2, a.crown);
    s.holes.push(h);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: x1 - x0, bevelEnabled: false }).rotateY(Math.PI / 2).translate(x0, 0, 0);
  g.computeVertexNormals(); k.add(g, colour);
}
/** kvádr zadaný mezemi */
const slab = (k: TowerKit, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, c: string) => k.box((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, Math.abs(z1 - z0), y0, y1, c);

/** cihlová hradba s oblounovou římsou, zatravněný násep, kolize zdi a pochozí tráva */
function ramparts(k: TowerKit, list: Rampart[], walks: XZ[][], reach: number): void {
  const bricks: number[][] = [], rolls: number[][] = [], grass: number[][] = [], far = k.lod > 1;
  for (const r of list) {
    const inner = offset(r.line, 0.65); // koruna zdi na pokos, v rozích bez mezery
    r.line.slice(1).forEach((b, i) => {
      const a = r.line[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]), ox = (b[1] - a[1]) / l, oz = -(b[0] - a[0]) / l, h = r.top[i], g = r.top[i + 1];
      const strip = (o0: number, y0: number, o1: number, y1: number): number[] => [a[0] + ox * o0, h + y0, a[1] + oz * o0, a[0] + ox * o1, h + y1, a[1] + oz * o1, b[0] + ox * o1, g + y1, b[1] + oz * o1, b[0] + ox * o0, g + y0, b[1] + oz * o0];
      if (!r.open) bricks.push([a[0], r.foot, a[1], a[0], h, a[1], b[0], g, b[1], b[0], r.foot, b[1]]);
      rolls.push([a[0], h, a[1], inner[i][0], h, inner[i][1], inner[i + 1][0], g, inner[i + 1][1], b[0], g, b[1]]); if (!far) rolls.push(strip(0.16, -0.32, 0.16, 0), strip(0, -0.32, 0.16, -0.32), strip(0.16, 0, 0, 0));
      if (!r.open) k.wall([a[0], a[1], b[0], b[1], b[0] - ox, b[1] - oz, a[0] - ox, a[1] - oz], Math.min(h, g));
    });
    grass.push(...lawn(r, far));
    // čela na koncích
    if (!r.open) ends(r).forEach((q, e) => { const p = [[r.line[e ? r.line.length - 1 : 0][0], r.top[e ? r.top.length - 1 : 0], r.line[e ? r.line.length - 1 : 0][1]], ...q]; for (let i = 1; i < p.length; i++) { const [a, b] = e ? [p[i - 1], p[i]] : [p[i], p[i - 1]]; bricks.push([a[0], r.foot, a[2], ...a, ...b, b[0], r.foot, b[2]]); } });
  }
  quads(k, bricks, brick); quads(k, rolls, roll); quads(k, grass, turf);
  if (!far) quads(k, walkQuads(list, walks, far), path);
  k.reach = reach; k.crownAt = crown(list);
}

export function leopoldGate(k: TowerKit): void {
  const { hx, hz, arch, door, attic: a } = LEO, u = -k.under, near = k.lod === 0;
  pierced(k, -hx, hx, [[-hz, u], [hz, u], [hz, LEO.deck], [-hz, LEO.deck]], [[0, arch], ...(k.lod < 2 ? [-1, 1].map((e): [number, Arch] => [e * door.z, { w: door.w, spring: door.h, crown: door.h }]) : [])], stone);
  if (k.lod < 2) for (const e of [-1, 1]) for (const [p, r] of LEO.pilasters) for (const s of near ? [1, -1] : [1]) {
    slab(k, s > 0 ? hx : -hx - 0.28, s > 0 ? hx + 0.28 : -hx, e * p, e * r, u, LEO.impost, trim);
    if (near) { slab(k, s > 0 ? hx : -hx - 0.42, s > 0 ? hx + 0.42 : -hx, e * (p - 0.06), e * (r + 0.06), u, LEO.plinth, stone); slab(k, s > 0 ? hx : -hx - 0.5, s > 0 ? hx + 0.5 : -hx, e * (p - 0.12), e * (r + 0.12), LEO.impost, LEO.frieze, trim); }
  }
  if (near) {
    for (let y = 1.7; y < 7.6; y += 0.72) for (const e of [-1, 1]) for (const [p, r] of LEO.pilasters) slab(k, hx + 0.2, hx + 0.3, e * p, e * r, y - 0.03, y + 0.03, dark);
    slab(k, hx - 0.6, hx - 0.5, -arch.w / 2, arch.w / 2, arch.spring - 0.1, arch.crown, wood);
    slab(k, hx, hx + 0.16, -hz, hz, LEO.architrave - 0.12, LEO.architrave + 0.12, trim);
    slab(k, hx, hx + 0.3, -0.5, 0.5, 6.75, 9.4, dark);
  }
  k.box(0, 0, hx * 2 + 1.1, hz * 2 + 1.1, LEO.cornice + 0.25, LEO.deck, trim);
  // nástavec s volutami a trojúhelným štítem
  const x0 = hx - a.t, side = (e: number): [number, number][] => { const c: [number, number][] = [[a.lion[1], LEO.deck], [a.lion[1], a.lionTop], [a.lion[0], a.lionTop]]; if (k.lod < 2) c.push([a.lion[0] - 0.55, 11.6], [a.half + 0.1, 12.4]); c.push([a.half, 13.2], [a.half, a.top]); return c.map(([z, y]) => [z * e, y]); };
  const right = side(1), left = side(-1).reverse();
  pierced(k, x0, hx, [...right, [0, a.apex], ...left], [], stone);
  if (k.lod < 2) {
    for (const e of [-1, 1]) {
      slab(k, hx, hx + 0.2, e * a.pilaster, e * a.half, LEO.deck, a.eave, trim); slab(k, x0 - 0.3, hx + 0.5, e * (a.pilaster - 0.1), e * (a.half + 0.4), a.eave, a.top, trim);
      bar(k, V(hx - 0.35, a.top + 0.05, e * (a.half + 0.2)), V(hx - 0.35, a.apex + 0.1, 0), 0.4, trim);
    }
    slab(k, hx, hx + 0.65, -0.62, 0.62, LEO.deck, 12.3, trim);
  }
  if (near) {
    for (const [z, y, w, h] of [[0, 14.4, 1.05, 2.1], [-1.5, 12.7, 0.95, 1.5], [1.5, 12.7, 0.95, 1.5]]) k.add(new THREE.CircleGeometry(0.5, 10).scale(w, h, 1).rotateY(Math.PI / 2).translate(hx + 0.12, y, z), dark);
    for (const z of [-0.3, 0.3]) slab(k, hx + 0.6, hx + 0.68, z - 0.07, z + 0.07, 11.4, 11.95, hole);
  }
  for (const e of k.lod < 2 ? [-1, 1] : []) {
    k.box(hx - 0.5, e * a.ball, 0.7, 0.7, 14.6, 15.6, trim); k.add(new THREE.IcosahedronGeometry(0.42, near ? 1 : 0).translate(hx - 0.5, 16, e * a.ball), dark);
    // ležící lev hledí ven
    const z = e * (a.lion[0] + a.lion[1]) / 2; k.box(hx - 0.7, z, 1.3, 0.55, a.lionTop, a.lionTop + 0.55, dark); k.box(hx - 0.25, z, 0.5, 0.5, a.lionTop + 0.4, a.lionTop + 1.15, dark);
  }
  k.box(hx - 0.5, 0, 0.8, 0.8, 15.7, 16.7, trim);
  k.prism(hx - 0.5, 0, 0.42, 5, 16.7, 17.5, dark, 0.2); if (near) { k.box(hx - 0.5, 0, 0.25, 1.15, 16.95, 17.5, dark); k.prism(hx - 0.42, 0, 0.13, 5, 17.4, 17.95, dark, 0.08); }
  wallRect(k, -hx, hx, -arch.w / 2 - 2, -arch.w / 2, LEO.deck); wallRect(k, -hx, hx, arch.w / 2, arch.w / 2 + 2, LEO.deck);
  for (const e of [-1, 1]) {
    const z0 = e * (door.z + door.w / 2), z1 = e * hz; wallRect(k, -hx, hx, Math.min(z0, z1), Math.max(z0, z1), LEO.deck);
  }
  ramparts(k, LEO_RAMPARTS, LEO_WALKS, 100);
  for (const [ax, az, bx, bz, t, h] of LEO.retaining) {
    const l = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / l * t / 2, nz = (bx - ax) / l * t / 2, p = [ax + nx, az + nz, bx + nx, bz + nz, bx - nx, bz - nz, ax - nx, az - nz];
    k.poly(p, u, h, stone); k.wall(p, h);
  }
}

export function taborGate(k: TowerKit): void {
  const { x0, x1, hz, arch, bastion: b } = TAB, u = -k.under, near = k.lod === 0;
  pierced(k, x0, x1, [[-hz, u], [hz, u], [hz, TAB.floor], [-hz, TAB.floor]], [[0, arch]], k.lod ? plaster : ashlar);
  if (near) for (const e of [-1, 1]) for (const [x, y] of [[x1, 0.05], [x0 - 0.05, 0.05]]) slab(k, x, x + y, e * TAB.stone, e * hz, u, TAB.floor, plaster);
  // patro a valbová střecha
  k.box((x0 + x1) / 2, 0, x1 - x0, hz * 2, TAB.floor, TAB.eave, plaster);
  if (k.lod < 2) k.box((x0 + x1) / 2, 0, x1 - x0 + 0.3, hz * 2 + 0.3, TAB.floor - 0.15, TAB.floor + 0.12, near ? dark : ashlar);
  const o = 0.25, E = TAB.eave, R = [TAB.hip, TAB.ridge, 0], F = [TAB.ridgeEnd, TAB.ridge, 0], zb = hz + o, xb = x0 - o, xf = x1 - 0.7;
  quads(k, [[xb, E, zb, xf, E, zb, ...F, ...R], [xf, E, -zb, xb, E, -zb, ...R, ...F], [xb, E, -zb, xb, E, zb, ...R, ...R], [xf, E, zb, xf, E, -zb, ...F, ...F]], tile);
  // cimbuří před střechou
  const p = 0.75, edges = k.lod < 2 ? [-hz, ...TAB.gaps, hz] : [-hz, hz];
  slab(k, x1 - p, x1, -hz, hz, TAB.eave, k.lod < 2 ? TAB.gap : TAB.merlon, plaster);
  for (const e of [-1, 1]) slab(k, x1 - 2.6, x1 - p, e * (hz - 0.5), e * hz, TAB.eave, TAB.gap, plaster);
  if (k.lod < 2) {
    for (let i = 0; i + 1 < edges.length; i++) {
      const z0 = edges[i] + (i ? TAB.gapW / 2 : 0), z1 = edges[i + 1] - (i + 2 < edges.length ? TAB.gapW / 2 : 0), y = TAB.merlon;
      slab(k, x1 - p, x1, z0, z1, TAB.gap, y - 0.35, plaster);
      quads(k, [[x1 + 0.1, y - 0.4, z1, x1 + 0.1, y - 0.4, z0, x1 - p - 0.1, y, z0, x1 - p - 0.1, y, z1]], cap);
    }
    slab(k, x1, x1 + 0.28, -hz - 0.15, hz + 0.15, TAB.order, TAB.cornice, plaster);
  }
  if (near) {
    for (const z of TAB.columns) { k.prism(x1 + 0.08, z, 0.24, 8, TAB.floor + 0.1, TAB.order, plaster); k.box(x1 + 0.08, z, 0.6, 0.6, TAB.order - 0.2, TAB.order, plaster); k.box(x1 + 0.08, z, 0.6, 0.6, TAB.floor + 0.1, TAB.floor + 0.3, plaster); }
    const plate = (z: number, y: number, w: number, h: number, colour: string) => slab(k, x1, x1 + 0.03, z - w / 2, z + w / 2, y, y + h, colour);
    for (const e of [-1, 1]) for (const s of [TAB.small, TAB.loop]) plate(e * s.z, s.y, s.w, s.h, hole);
    plate(0, TAB.blind.y, TAB.blind.w, TAB.blind.h, '#bdb6a6');
  }
  for (const e of [-1, 1]) wallRect(k, x0, x1, Math.min(e * arch.w / 2, e * hz), Math.max(e * arch.w / 2, e * hz), TAB.merlon);
  // cihlová bašta s průchodem
  const d = b.door, d0 = d.z - d.w / 2, d1 = d.z + d.w / 2;
  if (k.lod < 2) { slab(k, b.x0, b.x1, b.z0, d0, u, b.top, brick); slab(k, b.x0, b.x1, d1, b.z1, u - 1, b.top, brick); slab(k, b.x0, b.x1, d0, d1, d.h, b.top, brick); } else slab(k, b.x0, b.x1, b.z0, b.z1, u - 1, b.top, brick);
  if (near) slab(k, b.x1, b.x1 + 0.06, d0 - 0.35, d1 + 0.35, d.h, d.h + 0.4, trim);
  wallRect(k, b.x0, b.x1, b.z0, d0, b.top); wallRect(k, b.x0, b.x1, d1, b.z1, b.top);
  ramparts(k, TAB_RAMPARTS, TAB_WALKS, 90);
}
