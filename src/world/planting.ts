import { inStrakaParterre, strakaBankTrees, strakaRowHeight, strakaTreeHeight } from './strakaGarden';
// Osázení dlaždice (worker): stromy, keře a živé ploty z OSM a náhodné stromy v parcích, lesích, křovinách a na hřbitovech.
// Čistá logika (test tests/unit/planting.test.ts), deterministická podle dlaždice.
import type { AreaRec, TileData } from '../data/types';
import { KIND, BROAD, NEEDLE, TREE_KINDS, type TreeKind } from './treeKinds';
import { hash01, mulberry32, pointInRing } from '../core/util';
import { slopeAt, STEEP_SLOPE, type HeightFn } from './woodland';
import type { TreeArrays } from './workerProtocol';
import { TREE_SHAPE } from './treeShapes';
import { plantFreeAt } from './temporarySites';
import { inTileSpill } from './tileSpill';
import { inViewClearing } from './viewClearings';
import { gardenCrowns } from './castle/gardenDistance';
import { JIRSKA_YEW, JIRSKA_YEW_ROOM } from './castle/jirska';
import { CUT_SLOPES } from './lawns';

const MORAN_PARK = 3366627;
// Středy viditelných korun na západním okraji podle ortofota, výšky odhadem.
const MORAN_TREES: readonly [x: number, z: number, height: number][] = [
  [-153, 1351, 13],
  [-155, 1368, 15],
  [-156, 1377, 14],
  [-157, 1387, 15],
  [-157, 1398, 14],
  [-158, 1407, 14],
  [-158, 1417, 16],
  [-162, 1440, 15],
];
/**
 * Malé stříhané stromy, jejichž druh v mapě chybí. Maiselova synagoga: koruna nad plotem a nad lucernami podle fotografií
 * na Commons („Maisel Synagogue after the Last Reconstruction“, „Synagogue Maisel Prague 1“). [x, z]
 */
const CLIPPED: [number, number][] = [[-195.5, -136.9], [-196.2, -145.1]];
/** Staré Město a Josefov: v úzkých ulicích se koruna vejde mezi kmen a fasádu [x0, z0, x1, z1] */
const OLD_TOWN = [-620, -720, 420, 520];

/** vzdálenost bodu od nejbližšího domu, nejdál `far` (m) */
function facadeGap(t: TileData, x: number, z: number, far: number): number {
  let d2 = far * far;
  for (const { p } of t.buildings) for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const ax = p[j], az = p[j + 1], dx = p[i] - ax, dz = p[i + 1] - az, q = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    d2 = Math.min(d2, (x - ax - dx * q) ** 2 + (z - az - dz * q) ** 2);
  }
  return Math.sqrt(d2);
}

type Place = 'street' | 'park' | 'wood' | 'water';
/** druhy podle místa, když je OSM neuvádí (váhy; pražské ulice vedou lípy a javory, svahy duby, habry a javory) */
const MIX: Record<Place, [TreeKind, number][]> = {
  street: [['lipa', 0.4], ['javor', 0.26], ['akat', 0.16], ['jirovec', 0.07], ['platan', 0.07], ['tresen', 0.04]],
  park: [['lipa', 0.2], ['javor', 0.2], ['jirovec', 0.12], ['dub', 0.14], ['platan', 0.08], ['akat', 0.09], ['briza', 0.06], ['tresen', 0.03], ['tis', 0.03], ['smrk', 0.02], ['borovice', 0.03]],
  wood: [['dub', 0.4], ['javor', 0.24], ['lipa', 0.12], ['akat', 0.12], ['briza', 0.04], ['tis', 0.03], ['borovice', 0.03], ['smrk', 0.02]],
  water: [['vrba', 0.42], ['topol', 0.2], ['javor', 0.18], ['lipa', 0.2]],
};
const NEEDLES: [TreeKind, number][] = [['smrk', 0.42], ['borovice', 0.28], ['tis', 0.3]];
/** výška proti dospělému stromu (TREE_SHAPE.height): ulice nejnižší, les nejvyšší */
const SIZE: Record<Place, number> = { street: 0.68, park: 0.88, wood: 0.95, water: 0.85 };

function pick(mix: [TreeKind, number][], u: number): number {
  for (const [k, w] of mix) if ((u -= w) < 0) return KIND[k];
  return KIND[mix[0][0]];
}

/** druh v místě (x, z): sousední stromy bývají stejné, dvě třetiny si ho berou podle skupiny ~45 m */
export function kindAt(code: number, place: Place, x: number, z: number, u: number, group: number): number {
  if (code < TREE_KINDS.length) return code;
  if (code === NEEDLE) return pick(NEEDLES, u);
  const cell = hash01(Math.floor(x / 45) * 3571 + Math.floor(z / 45) * 65537 + 17);
  let k = pick(MIX[place], group < 0.66 ? cell : u);
  // listnatý podle OSM: jehličnan ze směsi vyměnit
  if (code === BROAD && TREE_SHAPE[TREE_KINDS[k]].needles) k = KIND.lipa;
  return k;
}

/** mřížka míst, kam se náhodný strom nevejde (cesty, koleje, budovy), 2 m na buňku */
export class PlantMask {
  private n: number;
  private cells: Uint8Array;
  constructor(private x0: number, private z0: number, size: number, private cell = 2) {
    this.n = Math.ceil(size / cell);
    this.cells = new Uint8Array(this.n * this.n);
  }
  blocked(x: number, z: number): boolean {
    const i = Math.floor((x - this.x0) / this.cell), j = Math.floor((z - this.z0) / this.cell);
    return i >= 0 && j >= 0 && i < this.n && j < this.n && this.cells[j * this.n + i] === 1;
  }
  private fill(ax: number, az: number, bx: number, bz: number, inside: (x: number, z: number) => boolean): void {
    const c = this.cell, lo = (v: number, o: number) => Math.max(0, Math.floor((v - o) / c)), hi = (v: number, o: number) => Math.min(this.n - 1, Math.floor((v - o) / c));
    for (let j = lo(az, this.z0); j <= hi(bz, this.z0); j++) for (let i = lo(ax, this.x0); i <= hi(bx, this.x0); i++) {
      if (!this.cells[j * this.n + i] && inside(this.x0 + (i + 0.5) * c, this.z0 + (j + 0.5) * c)) this.cells[j * this.n + i] = 1;
    }
  }
  addLine(p: ArrayLike<number>, half: number): void {
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i], az = p[i + 1], dx = p[i + 2] - ax, dz = p[i + 3] - az, l2 = dx * dx + dz * dz || 1;
      this.fill(Math.min(ax, ax + dx) - half, Math.min(az, az + dz) - half, Math.max(ax, ax + dx) + half, Math.max(az, az + dz) + half, (x, z) => {
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), ex = x - ax - dx * t, ez = z - az - dz * t;
        return ex * ex + ez * ez < half * half;
      });
    }
  }
  addPoly(p: ArrayLike<number>): void {
    const [a, b, c, d] = bounds(p), cell = this.cell, n = this.n, xs: number[] = [];
    const lo = (v: number, o: number) => Math.max(0, Math.floor((v - o) / cell)), hi = (v: number, o: number) => Math.min(n - 1, Math.floor((v - o) / cell));
    const i0 = lo(a, this.x0), i1 = hi(c, this.x0);
    // jako pointInRing ve středech buněk, průsečíky řádku se ale spočítají jen jednou
    for (let j = lo(b, this.z0), j1 = hi(d, this.z0); j <= j1; j++) {
      const z = this.z0 + (j + 0.5) * cell;
      xs.length = 0;
      for (let i = 0, k = p.length - 2; i < p.length; k = i, i += 2) {
        const xi = p[i], zi = p[i + 1], xk = p[k], zk = p[k + 1];
        if ((zi > z) !== (zk > z)) xs.push(((xk - xi) * (z - zi)) / (zk - zi) + xi);
      }
      if (!xs.length) continue;
      for (let i = i0; i <= i1; i++) {
        if (this.cells[j * n + i]) continue;
        const x = this.x0 + (i + 0.5) * cell;
        let inside = false;
        for (let q = 0; q < xs.length; q++) if (x < xs[q]) inside = !inside;
        if (inside) this.cells[j * n + i] = 1;
      }
    }
  }
}

function bounds(p: ArrayLike<number>): [number, number, number, number] {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); c = Math.max(c, p[i]); b = Math.min(b, p[i + 1]); d = Math.max(d, p[i + 1]); }
  return [a, b, c, d];
}
function inArea(x: number, z: number, a: AreaRec): boolean {
  if (!pointInRing(x, z, a.p)) return false;
  for (const h of a.holes ?? []) if (pointInRing(x, z, h)) return false;
  return true;
}

/** stromů na m²: les a strmý park hustě (koruny splývají), rovný park řidší, křoviny hlavně keře */
const CUT_SLOPE = 0.25, WOOD = 1 / 160, PARK = 1 / 210, CEMETERY = 1 / 260, SCRUB = 1 / 60;

const FOOT = new Set(['footway', 'path', 'steps', 'cycleway', 'pedestrian', 'track']);

/** Kde strom stát nesmí: vozovky, koleje a domy. `drive`/`foot` = odstup od vozovek a pěšin (m), `cell` = jemnost mřížky. */
function solidMask(t: TileData, size: number, drive = 1.2, foot = 1.2, cell = 2, bridges = false): PlantMask {
  const mask = new PlantMask(t.tx * size - 4, t.tz * size - 4, size + 8, cell);
  for (const r of t.roads) if (!r.tunnel && (bridges || !r.bridge)) mask.addLine(r.p, r.w / 2 + (FOOT.has(r.t) ? foot : drive));
  for (const r of t.rails) if (!r.tunnel && (bridges || !r.bridge) && r.t !== 'subway') mask.addLine(r.p, 2.5);
  for (const b of t.buildings) mask.addPoly(b.p);
  return mask;
}

/** nejdál, kam se strom z mapy posune z vody na břeh (m) */
const ASHORE = 16;
/** nejmenší rozestup posunutých stromů (m) */
const APART = 2.5;

/**
 * Stromy z mapy, které by stály ve vodě, posune na nejbližší volné místo na břehu: obrys řeky v mapě leží místy
 * až 12 m před skutečným břehem. Strom bez suchého místa v dosahu vynechá. Mění data dlaždice, aby strom, jeho kolize
 * i parkování vedle něj zůstaly na jednom místě.
 */
export function treesAshore(t: TileData, size: number, sunk: (x: number, z: number) => boolean): void {
  // nejdřív volný trávník mimo chodník; mezi vodou a pěšinou ale bývá jen metr země, pak stačí, že kmen nestojí přímo na ní
  let masks: PlantMask[] | undefined;
  const trees: number[] = [], info: number[] = [];
  for (let i = 0; i < t.trees.length; i += 2) {
    let x = t.trees[i], z = t.trees[i + 1], stands = !sunk(x, z);
    if (!stands && !masks) {
      masks = [solidMask(t, size, 3, 1, 1, true), solidMask(t, size, 1.2, 0.3, 1, true)];
      for (let k = 0; k < t.trees.length; k += 2) if (!sunk(t.trees[k], t.trees[k + 1])) for (const m of masks) m.addLine([t.trees[k], t.trees[k + 1], t.trees[k], t.trees[k + 1]], APART);
    }
    for (let k = 0; !stands && k < ASHORE * 32; k++) {
      const n = k % (ASHORE * 16), a = n * Math.PI / 8, r = 1 + (n >> 4), px = t.trees[i] + Math.cos(a) * r, pz = t.trees[i + 1] + Math.sin(a) * r;
      if (Math.floor(px / size) !== t.tx || Math.floor(pz / size) !== t.tz) continue; // silnice sousední dlaždice tu nejsou
      if (!sunk(px, pz) && !masks![k < ASHORE * 16 ? 0 : 1].blocked(px, pz)) {
        x = px; z = pz; stands = true;
        for (const m of masks!) m.addLine([px, pz, px, pz], APART); // další strom si najde jiné místo
      }
    }
    if (stands) { trees.push(x, z); info.push(t.treeInfo[i], t.treeInfo[i + 1]); }
  }
  if (masks) { t.trees = Float32Array.from(trees); t.treeInfo = Float32Array.from(info); }
}

/**
 * Stromy dlaždice jako instance: matice (posun, otočení, měřítko) a trojice [druh, varianta 0–1, výška nad zemí v m].
 * Prvních `fixed` je z OSM (kreslí se vždy), zbytek je náhodný a zamíchaný, takže hustota z nastavení řídne všude stejně.
 */
/** Povltavská nad Zenklovou: u východního konce je deska skoro v zemi a křoví i živý plot jí prorůstaly. */
const DECK_END = { id: 134468539, length: 30, walk: 2.5 };

/** Zasáhl by porost o poloměru `reach` do chodníku nebo lampy u východního konce toho mostu? */
function deckEndGuard(t: TileData): (x: number, z: number, reach: number) => boolean {
  const road = t.roads.find((r) => r.id === DECK_END.id && r.bridge);
  if (!road) return () => false;
  const p = road.p;
  let east = -Infinity;
  for (let i = 0; i < p.length; i += 2) east = Math.max(east, p[i]);
  return (x, z, reach) => {
    for (let i = 2; i < p.length; i += 2) {
      const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az;
      const s = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      if (ax + dx * s > east - DECK_END.length && Math.hypot(x - ax - dx * s, z - az - dz * s) < road.w / 2 + DECK_END.walk + reach) return true;
    }
    return false;
  };
}

export function plantTile(t: TileData, size: number, height: HeightFn, isWater: (x: number, z: number) => boolean,
  /** země pod hladinou řeky */ sunk: (x: number, z: number) => boolean = () => false): TreeArrays | null {
  const rnd = mulberry32(Math.floor(hash01(t.tx * 7919 + t.tz * 104729) * 2 ** 31) + 1234);
  const mats: number[] = [], infos: number[] = [];
  const nearWater = (x: number, z: number) => isWater(x + 9, z) || isWater(x - 9, z) || isWater(x, z + 9) || isWater(x, z - 9);
  const put = (x: number, z: number, kind: number, h: number, omit = false, room = Infinity, random = rnd, trimmedRow = false) => {
    const { height: tall, radius } = TREE_SHAPE[TREE_KINDS[kind]], full = h / tall, a = random() * Math.PI * 2, wide = full * (trimmedRow ? 0.58 : 1) * (0.9 + random() * 0.2);
    // k fasádě se koruna zúží; nižší je také, ale ne ve stejném poměru: u domu strom roste do výšky
    const w = Math.min(wide, Math.max(room - 0.15, 1) / radius), s = w < wide ? Math.min(full, w * 1.5) : full, c = Math.cos(a) * w, si = Math.sin(a) * w;
    // Vynechat až po zamíchání a spotřebovat stejná náhodná čísla jako bez masky.
    // Tvarované koruny v zahradě používají nejtmavší jarní a letní odstín.
    // Posun o celé násobky 1/57 zachová semínko větvení UltraTrees.
    const v = random();
    const variant = trimmedRow ? (v * 57 % 6) / 57 : v;
    if (omit) return;
    mats.push(c, 0, -si, 0, 0, s, 0, 0, si, 0, c, 0, x, height(x, z), z, 1);
    infos.push(kind, variant, s < full ? s * tall : h);
  };
  const parks = t.areas.filter((a) => a.k === 'park' || a.k === 'forest' || a.k === 'cemetery' || a.k === 'orchard').map((a) => ({ a, b: bounds(a.p) }));
  for (let i = 0; i < t.trees.length; i += 2) {
    const x = t.trees[i], z = t.trees[i + 1], green = parks.some(({ a, b }) => x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3] && inArea(x, z, a));
    const place: Place = nearWater(x, z) ? 'water' : green ? 'park' : 'street';
    const clipped = CLIPPED.some(([cx, cz]) => Math.abs(cx - x) < 0.3 && Math.abs(cz - z) < 0.3), wild = kindAt(t.treeInfo[i], place, x, z, rnd(), rnd());
    // OSM 14270712678 je listnáč, na fotografii je vidět převislá koruna.
    const willow = t.tx === -1 && t.tz === 2 && t.treeInfo[i] === BROAD &&
      Math.abs(x + 87.8) < 0.3 && Math.abs(z - 1205.5) < 0.3;
    const kind = clipped ? KIND.kulovity : willow ? KIND.vrba : wild, shape = TREE_SHAPE[TREE_KINDS[kind]];
    const room = !clipped && x > OLD_TOWN[0] && z > OLD_TOWN[1] && x < OLD_TOWN[2] && z < OLD_TOWN[3] ? facadeGap(t, x, z, 8) : Infinity;
    const osm = t.treeInfo[i + 1];
    const naturalHeight = osm >= 2 || (osm > 0 && kind === KIND.ker) ? Math.min(osm, shape.height * 1.8) : clipped ? 5 + rnd() * 0.5 : shape.height * (shape.height < 8 ? 1 : SIZE[place]) * (0.85 + rnd() * 0.3);
    // Zachovat náhodnou řadu okolní výsadby i při vynechání starého bodu.
    const trimmed = strakaRowHeight(x, z);
    if (trimmed === undefined) put(x, z, kind, strakaTreeHeight(x, z, naturalHeight), false, room);
    else put(x, z, KIND.jinan, trimmed, trimmed === 0, Infinity, rnd, true);
  }
  const onDeckEnd = deckEndGuard(t);
  // živý plot: měřítko x = polovina délky, y = výška, z = polovina šířky
  for (let i = 0; i < t.hedges.length; i += 6) {
    const [ax, az, bx, bz, h, kind] = t.hedges.subarray(i, i + 6), dx = (bx - ax) / 2, dz = (bz - az) / 2, l = Math.hypot(dx, dz) || 1, w = 0.3 + h * 0.14;
    const x = (ax + bx) / 2, z = (az + bz) / 2;
    const variant = rnd(); // i vynechaný úsek spotřebuje své číslo, ostatní porost zůstane stejný
    if (onDeckEnd(x, z, w) || onDeckEnd(ax, az, w) || onDeckEnd(bx, bz, w)) continue;
    mats.push(dx * 1.06, 0, dz * 1.06, 0, 0, h, 0, 0, (-dz / l) * w, 0, (dx / l) * w, 0, x, (height(ax, az) + height(bx, bz)) / 2 - 0.08, z, 1);
    infos.push(kind, variant, h);
  }
  const mask = solidMask(t, size);
  const beds = t.areas.filter((a) => a.k.startsWith('pitch') || a.k === 'playground' || a.k === 'flowerbed' || a.k === 'square');
  for (const a of beds) mask.addPoly(a.p);
  // park v sadu nepřidává (řady stojí v datech), lesík uvnitř sadu ano (Seminářská zahrada)
  const orchards = new PlantMask(t.tx * size - 4, t.tz * size - 4, size + 8);
  for (const a of t.areas) if (a.k === 'orchard') orchards.addPoly(a.p);
  // Keře na svazích zářezů u tunelů. Vlastní náhodná řada, ostatní stromy v dlaždici se jejich přidáním nezmění.
  for (const a of t.areas) if (CUT_SLOPES.some((s) => s.id === a.id)) {
    const own = mulberry32(-a.id), [x0, z0, x1, z1] = bounds(a.p), tubes = t.roads.filter((r) => r.tunnel);
    const free = new PlantMask(t.tx * size - 4, t.tz * size - 4, size + 8);
    for (const r of tubes) free.addLine(r.p, r.w / 2 + 3);
    for (const r of t.roads) if (r.bridge) free.addLine(r.p, r.w / 2 + 3);
    for (let k = Math.floor((x1 - x0) * (z1 - z0) / 14); k > 0; k--) {
      const x = x0 + own() * (x1 - x0), z = z0 + own() * (z1 - z0), h = 0.9 + own() * 1.5, turn = own() * Math.PI * 2, variant = own(), dense = own();
      // v hloučcích po několika metrech, mezi nimi tráva
      if (dense > (hash01(Math.floor(x / 9) * 3571 + Math.floor(z / 9) * 65537 + 5) < 0.45 ? 0.6 : 0.06)) continue;
      if (x < t.tx * size || x >= (t.tx + 1) * size || z < t.tz * size || z >= (t.tz + 1) * size) continue;
      if (slopeAt(height, x, z) < CUT_SLOPE || mask.blocked(x, z) || free.blocked(x, z) || !inArea(x, z, a)) continue;
      const s = h / TREE_SHAPE.ker.height, c = Math.cos(turn) * s, si = Math.sin(turn) * s;
      mats.push(c, 0, -si, 0, 0, s, 0, 0, si, 0, c, 0, x, height(x, z), z, 1);
      infos.push(KIND.ker, variant, h);
    }
  }
  // Koruny jižních zahrad ve stejné dávce jako okolní park. Vlastní náhodná řada
  // zachovává polohy, druhy a tvary původních stromů i při změně hustoty.
  if (t.tz === -1 && (t.tx === -4 || t.tx === -3)) {
    const own = mulberry32(1411);
    const vines = t.areas.filter(a => a.k === 'vineyard');
    const planted: number[][] = [];
    for (const [x, z, h] of gardenCrowns) {
      if (Math.floor(x / size) !== t.tx || Math.floor(z / size) !== t.tz || mask.blocked(x, z) || isWater(x, z) || sunk(x, z)) continue;
      if (vines.some(a => inArea(x, z, a)) || !parks.some(({ a }) => inArea(x, z, a))) continue;
      const shrub = h < 5, room = facadeGap(t, x, z, 9);
      if (room < (shrub ? 1.5 : 3) || planted.some(([px, pz]) => Math.hypot(x - px, z - pz) < 3)) continue;
      planted.push([x, z]);
      put(x, z, shrub ? KIND.ker : own() < 0.5 ? KIND.lipa : KIND.javor, h, false, room, own);
    }
  }
  if (t.tx === -3 && t.tz === -1 && !sunk(JIRSKA_YEW[0], JIRSKA_YEW[1])) {
    const own = mulberry32(28649);
    put(JIRSKA_YEW[0], JIRSKA_YEW[1], KIND.tis, 3.8, false, JIRSKA_YEW_ROOM, own);
  }
  if (t.tx === -2 && t.tz === -1 && t.roads.some(r => r.id === 41382880)) {
    const own = mulberry32(41382880);
    for (const {x,z,h,kind,room} of strakaBankTrees) {
      if (!sunk(x,z)) put(x,z,KIND[kind],h,false,room,own);
    }
  }
  const moran = t.tx === -1 && t.tz === 2 ? parks.filter(({ a }) => a.id === MORAN_PARK && a.k === 'park') : [];
  const moranTrees = moran.length ? MORAN_TREES.filter(([x, z]) =>
    moran.some(({ a }) => inArea(x, z, a)) && !mask.blocked(x, z) && !sunk(x, z) && !isWater(x, z) &&
    !t.trees.some((px, i) => i % 2 === 0 && Math.hypot(x - px, z - t.trees[i+1]) < 4)) : [];
  if (moranTrees.length) {
    const own = mulberry32(MORAN_PARK);
    for (const [x, z, h] of moranTrees) put(x, z, KIND.lipa, h, false, Infinity, own);
  }
  // křoví na svazích patří k pevným: řídké by nechalo stráň holou
  const fixed = infos.length / 3;
  const spots: [number, number, number, number][] = [];
  for (const a of t.areas) {
    const park = a.k === 'park', scrub = a.k === 'scrub';
    // park: kandidáti v hustotě lesa, na rovině projde jen PARK / WOOD z nich
    const density = a.k === 'forest' || park ? WOOD : a.k === 'cemetery' ? CEMETERY : scrub ? SCRUB : 0;
    if (!density) continue;
    const [x0, z0, x1, z1] = bounds(a.p);
    const count = Math.min(2500, Math.floor((x1 - x0) * (z1 - z0) * density));
    for (let k = 0; k < count; k++) {
      const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0), r = rnd();
      if (mask.blocked(x, z) || (park && orchards.blocked(x, z)) || !inArea(x, z, a) || isWater(x, z)) continue;
      const wood = a.k === 'forest' || (park && slopeAt(height, x, z) >= STEEP_SLOPE);
      if (park && !wood && r >= PARK / WOOD) continue;
      // křoviny: keře a místy nižší strom
      if (scrub && r > 0.12) { spots.push([x, z, KIND.ker, 1.6 + rnd() * 2]); continue; }
      const place: Place = nearWater(x, z) ? 'water' : wood || scrub ? 'wood' : 'park', kind = kindAt(255, place, x, z, rnd(), rnd());
      spots.push([x, z, kind, TREE_SHAPE[TREE_KINDS[kind]].height * SIZE[place] * (scrub ? 0.55 : 0.75 + rnd() * 0.4)]);
    }
  }
  for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [spots[i], spots[j]] = [spots[j], spots[i]]; }
  // maska má hrubou mřížku, u šikmé hrany hřiště by propustila kmen dovnitř
  const play = beds.filter((a) => a.k.startsWith('pitch') || a.k === 'playground').map((a) => ({ a, b: bounds(a.p) }));
  const clearings: number[] = [];
  for (let i = 0; i < spots.length; i++) {
    const [x, z, kind, h] = spots[i];
    const shape = TREE_SHAPE[TREE_KINDS[kind]], s = h / shape.height;
    const omit = inViewClearing(x, z) || inStrakaParterre(x, z) || sunk(x, z) || inTileSpill(t.tx, t.tz, x, z) || plantFreeAt(x, z, shape.radius * s, shape.base * s < 1.5)
      || moranTrees.some(([tx, tz]) => Math.hypot(x - tx, z - tz) < 4)
      || onDeckEnd(x, z, shape.radius * s)
      || play.some(({ a, b }) => x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3] && inArea(x, z, a));
    if (omit) clearings.push(i);
    put(x, z, kind, h, omit);
  }
  const count = infos.length / 3;
  return count ? { matrices: Float32Array.from(mats), infos: Float32Array.from(infos), count, fixed, ...(clearings.length ? { clearings: Uint32Array.from(clearings) } : {}) } : null;
}
