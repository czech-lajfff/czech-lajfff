// Obrubníky Ultra: většina ulic má chodník v datech jako samostatnou cestu, pás vozovky pak nemá schod. Síť se nemění;
// z hotové geometrie se dopočte atribut `aCurb` a schod kreslí shader silnic jako vozovku zapuštěnou pod úroveň chodníku.
//   vozovka: x = vzdálenost k nejbližšímu přechodu (m, nejvýš FAR), y = 1 na kraji, kde má být obrubník
//   přechod: x = délka pásu (m), 0 pro pevný začátek pruhů
//   cesta: x, y = vzdálenost ke konci a začátku pásu, na který nic nenavazuje (jinak JOINED); okraj sněhu tu není rovný (snowShader.ts)
import * as THREE from 'three';
import { TILE_SIZE } from '../../data/worldCodec.mjs';
import { FIXED_ZEBRA, KIND, STREET_FLOOR } from '../../roads/roadGeometry';

/** dál už přechod obrubník nesnižuje */
export const FAR = 16;
export const JOINED = 99;
const CELL = 0.5, GRID = 16;
const WALKS = new Set<number>([KIND.footway, KIND.pedestrian]), PAVED = new Set<number>([...WALKS, KIND.mosaic, KIND.sidewalk, KIND.carriage, KIND.nonAsphalt]);

type Attr = { array: ArrayLike<number> };
interface Part { pos: ArrayLike<number>; road: ArrayLike<number>; idx: ArrayLike<number> }
const part = (g: THREE.BufferGeometry): Part => ({ pos: (g.getAttribute('position') as Attr).array, road: (g.getAttribute('aRoad') as Attr).array, idx: g.getIndex()!.array });
const kindOf = (p: Part, i: number): number => (p.road[i * 4 + 3] + 0.5) >> 8;
const key = (x: number, z: number): number => (Math.round(x * 10) + 400000) * 1000000 + Math.round(z * 10) + 400000;

/** vozovky dlaždice v rastru po 0,5 m: jestli na bod za krajem navazuje další vozovka */
class Cover {
  private bits: Uint8Array;
  private nx: number;
  constructor(private x0: number, private z0: number, x1: number, z1: number) {
    this.nx = Math.ceil((x1 - x0) / CELL) + 1;
    this.bits = new Uint8Array(this.nx * (Math.ceil((z1 - z0) / CELL) + 1));
  }
  triangle(ax: number, az: number, bx: number, bz: number, cx: number, cz: number): void {
    const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (Math.abs(area) < 1e-4) return;
    const s = Math.sign(area), i0 = Math.ceil((Math.min(ax, bx, cx) - this.x0) / CELL), i1 = Math.floor((Math.max(ax, bx, cx) - this.x0) / CELL);
    const j0 = Math.ceil((Math.min(az, bz, cz) - this.z0) / CELL), j1 = Math.floor((Math.max(az, bz, cz) - this.z0) / CELL);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = this.x0 + i * CELL, z = this.z0 + j * CELL;
      if (((bx - ax) * (z - az) - (bz - az) * (x - ax)) * s >= 0 && ((cx - bx) * (z - bz) - (cz - bz) * (x - bx)) * s >= 0 && ((ax - cx) * (z - cz) - (az - cz) * (x - cx)) * s >= 0) this.bits[j * this.nx + i] = 1;
    }
  }
  at(x: number, z: number): boolean { return this.bits[Math.round((z - this.z0) / CELL) * this.nx + Math.round((x - this.x0) / CELL)] === 1; }
}

export interface WayTile { tx: number; tz: number; data: { roads: readonly { p: ArrayLike<number> }[] } }
/** kus cesty může přes hranici dlaždice přesahovat o půl úseku (build-world.mjs dělí úseky nejvýš po 100 m) */
const OVERHANG = 51;
const NODE = 0.3;
export interface FreeEnds { (x: number, z: number): boolean; waits?: boolean }

/**
 * Volné konce cest podle uzlů OSM: v bodě končí jediný kus a žádná jiná cesta tudy nevede. Počítají se i mosty, podchody
 * a schody, které v geometrii silnic nejsou, a kusy v sousedních dlaždicích. Kde soused ještě není načtený, konec volný není
 * a `waits` řekne, že se má dlaždice po jeho načtení přepočítat.
 */
export function freeEnds(tx: number, tz: number, tiles: Iterable<WayTile>): FreeEnds {
  const cells = new Map<number, number[]>(), loaded = new Set<number>(), x0 = tx * TILE_SIZE, z0 = tz * TILE_SIZE;
  const id = (i: number, j: number): number => (i + 100000) * 1000000 + j + 100000;
  for (const t of tiles) {
    if (Math.abs(t.tx - tx) > 1 || Math.abs(t.tz - tz) > 1) continue;
    loaded.add((t.tx - tx + 1) * 3 + t.tz - tz + 1);
    for (const { p } of t.data.roads) for (let i = 0; i < p.length; i += 2) {
      const x = p[i], z = p[i + 1];
      if (x < x0 - OVERHANG || z < z0 - OVERHANG || x > x0 + TILE_SIZE + OVERHANG || z > z0 + TILE_SIZE + OVERHANG) continue;
      const k = id(Math.floor(x), Math.floor(z)), l = cells.get(k), end = i === 0 || i === p.length - 2 ? 1 : 2;
      if (l) l.push(x, z, end); else cells.set(k, [x, z, end]);
    }
  }
  const isFree: FreeEnds = (x, z) => {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      if (loaded.has(i * 3 + j)) continue;
      const nx = x0 + (i - 1) * TILE_SIZE, nz = z0 + (j - 1) * TILE_SIZE;
      if (x > nx - OVERHANG && x < nx + TILE_SIZE + OVERHANG && z > nz - OVERHANG && z < nz + TILE_SIZE + OVERHANG) { isFree.waits = true; return false; }
    }
    let n = 0;
    for (let i = Math.floor(x - NODE); i <= Math.floor(x + NODE); i++) for (let j = Math.floor(z - NODE); j <= Math.floor(z + NODE); j++) {
      const l = cells.get(id(i, j));
      for (let k = 0; l && k < l.length; k += 3) if (Math.hypot(l[k] - x, l[k + 1] - z) < NODE) n += l[k + 2];
    }
    return n === 1;
  };
  return isFree;
}

/** doplní `aCurb` geometriím jedné dlaždice (kvadranty se řeší společně, na jejich hranici schod nekončí); `isFree` viz freeEnds */
export function addCurbs(geos: THREE.BufferGeometry[], isFree: (x: number, z: number) => boolean = () => true): void {
  const parts = geos.map(part), box = new THREE.Box3();
  for (const g of geos) { g.computeBoundingBox(); box.union(g.boundingBox!); }
  const cover = new Cover(box.min.x - 2, box.min.z - 2, box.max.x + 2, box.max.z + 2);
  const paved = new Cover(box.min.x - 2, box.min.z - 2, box.max.x + 2, box.max.z + 2);
  const raised = new Set<number>(), zebra = new Map<number, number[]>();
  for (const p of parts) {
    for (let i = 0; i < p.road.length / 4; i++) if (kindOf(p, i) === KIND.curb) raised.add(key(p.pos[i * 3], p.pos[i * 3 + 2]));
    for (let t = 0; t < p.idx.length; t += 3) {
      const [a, b, c] = [p.idx[t], p.idx[t + 1], p.idx[t + 2]], k = kindOf(p, a);
      if (p.road[a * 4 + 3] === STREET_FLOOR) continue;
      if (PAVED.has(k)) paved.triangle(p.pos[a * 3], p.pos[a * 3 + 2], p.pos[b * 3], p.pos[b * 3 + 2], p.pos[c * 3], p.pos[c * 3 + 2]);
      // zvednutý ostrůvek má vlastní obrubník a kolej v dlažbě nebo asfaltu na vozovku navazuje, schod vozovky mezi ně nepatří
      const flush = k === KIND.sidewalk || k === KIND.mosaic || (k === KIND.tram && !((p.road[a * 4 + 3] + 0.5) & (1 | 64)));
      if (k === KIND.carriage || k === KIND.nonAsphalt || flush) cover.triangle(p.pos[a * 3], p.pos[a * 3 + 2], p.pos[b * 3], p.pos[b * 3 + 2], p.pos[c * 3], p.pos[c * 3 + 2]);
      else if (k === KIND.zebra) {
        // osa přechodu: body u = 0 na hranách trojúhelníku
        const on: number[] = [];
        for (const [i, j] of [[a, b], [b, c], [c, a]]) {
          const ui = p.road[i * 4], uj = p.road[j * 4];
          if (ui * uj >= 0) continue;
          const f = ui / (ui - uj);
          on.push(p.pos[i * 3] + (p.pos[j * 3] - p.pos[i * 3]) * f, p.pos[i * 3 + 2] + (p.pos[j * 3 + 2] - p.pos[i * 3 + 2]) * f);
        }
        if (on.length !== 4) continue;
        for (let gx = Math.floor((Math.min(on[0], on[2]) - FAR) / GRID); gx <= Math.floor((Math.max(on[0], on[2]) + FAR) / GRID); gx++)
          for (let gz = Math.floor((Math.min(on[1], on[3]) - FAR) / GRID); gz <= Math.floor((Math.max(on[1], on[3]) + FAR) / GRID); gz++) {
            const id = gx * 100003 + gz, list = zebra.get(id);
            if (list) list.push(...on); else zebra.set(id, [...on]);
          }
      }
    }
  }
  const toZebra = (x: number, z: number): number => {
    let best = FAR;
    const l = zebra.get(Math.floor(x / GRID) * 100003 + Math.floor(z / GRID));
    for (let i = 0; l && i < l.length; i += 4) {
      const dx = l[i + 2] - l[i], dz = l[i + 3] - l[i + 1], t = Math.max(0, Math.min(1, ((x - l[i]) * dx + (z - l[i + 1]) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - l[i] - dx * t, z - l[i + 1] - dz * t));
    }
    return best;
  };
  parts.forEach((p, gi) => {
    const n = p.road.length / 4, out = new Float32Array(n * 2), dir = new Float32Array(n * 2), group = new Int32Array(n).map((_, i) => i);
    const root = (i: number): number => { while (group[i] !== i) i = group[i] = group[group[i]]; return i; };
    for (let t = 0; t < p.idx.length; t += 3) {
      const v = [p.idx[t], p.idx[t + 1], p.idx[t + 2]], k = kindOf(p, v[0]);
      if (k === KIND.zebra || WALKS.has(k)) { group[root(v[1])] = root(v[0]); group[root(v[2])] = root(v[0]); }
      if (k !== KIND.carriage) continue;
      // směr růstu u ve světě
      const [a, b, c] = v, x1 = p.pos[b * 3] - p.pos[a * 3], z1 = p.pos[b * 3 + 2] - p.pos[a * 3 + 2], x2 = p.pos[c * 3] - p.pos[a * 3], z2 = p.pos[c * 3 + 2] - p.pos[a * 3 + 2];
      const d = x1 * z2 - x2 * z1, u1 = p.road[b * 4] - p.road[a * 4], u2 = p.road[c * 4] - p.road[a * 4];
      if (Math.abs(d) < 1e-4) continue;
      const gx = (u1 * z2 - u2 * z1) / d, gz = (u2 * x1 - u1 * x2) / d, l = Math.hypot(gx, gz) || 1;
      for (const i of v) { dir[i * 2] += gx / l; dir[i * 2 + 1] += gz / l; }
    }
    const length = new Map<number, number>();
    for (let i = 0; i < n; i++) if (kindOf(p, i) === KIND.zebra) length.set(root(i), Math.max(length.get(root(i)) ?? 0, p.road[i * 4 + 1]));
    for (let i = 0; i < n; i++) {
      const k = kindOf(p, i), x = p.pos[i * 3], z = p.pos[i * 3 + 2];
      if (k === KIND.zebra && !(p.road[i * 4 + 3] & FIXED_ZEBRA)) out[i * 2] = length.get(root(i))!;
      if (k !== KIND.carriage) continue;
      const u = p.road[i * 4], l = Math.hypot(dir[i * 2], dir[i * 2 + 1]) || 1, side = (Math.sign(u) * 0.8) / l;
      out[i * 2] = toZebra(x, z);
      out[i * 2 + 1] = Math.abs(u) > p.road[i * 4 + 2] - 0.05 && !raised.has(key(x, z)) && !cover.at(x + dir[i * 2] * side, z + dir[i * 2 + 1] * side) ? 1 : 0;
    }
    // volné konce cest: metr za koncem pásu už není žádná zpevněná plocha
    const walks = new Map<number, number[]>();
    for (let i = 0; i < n; i++) if (WALKS.has(kindOf(p, i))) { const l = walks.get(root(i)); if (l) l.push(i); else walks.set(root(i), [i]); }
    for (const list of walks.values()) {
      const s = list.map((i) => p.road[i * 4 + 1]), s0 = Math.min(...s), s1 = Math.max(...s);
      const mid = (at: number): [number, number] => {
        let x = 0, z = 0, c = 0;
        list.forEach((i, j) => { if (Math.abs(s[j] - at) < 1e-3) { x += p.pos[i * 3]; z += p.pos[i * 3 + 2]; c++; } });
        return [x / c, z / c];
      };
      const inner = (from: number, dir: number): number => s.reduce((a, v) => ((v - from) * dir > 1e-3 && Math.abs(v - from) < Math.abs(a - from) ? v : a), from + dir * 1e6);
      const free = (end: number, dir: number): boolean => {
        const next = inner(end, dir);
        if (Math.abs(next) > 1e5) return false;
        const [x, z] = mid(end), [ix, iz] = mid(next), l = Math.hypot(x - ix, z - iz) || 1;
        return !paved.at(x + (x - ix) / l, z + (z - iz) / l) && isFree(x, z);
      };
      const f0 = free(s0, 1), f1 = free(s1, -1);
      list.forEach((i, j) => { out[i * 2] = f1 ? s1 - s[j] : JOINED; out[i * 2 + 1] = f0 ? s[j] - s0 : JOINED; });
    }
    // při přepočtu se přepíše stávající pole, starý buffer by na GPU zůstal
    const old = geos[gi].getAttribute('aCurb') as THREE.BufferAttribute | undefined;
    if (old) { old.copyArray(out); old.needsUpdate = true; } else geos[gi].setAttribute('aCurb', new THREE.BufferAttribute(out, 2));
  });
}
