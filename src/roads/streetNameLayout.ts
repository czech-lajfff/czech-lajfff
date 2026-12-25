// Nároží pojmenovaných ulic: čistá logika nad grafem a obrysy. Žádné hádání názvů podle nejbližšího POI.
import { ringArea } from '../core/util';
import { toLocal } from '../geo/proj';
import { EDGE, WAY } from '../data/roadCodec.mjs';
import type { RoadGraph } from './RoadGraph';

export const PLAQUE_WIDTH = 0.8;
export const PLAQUE_HEIGHT = 0.4;
// IPR doporučuje polohu vůči římse, nikoli pevnou výšku. V modelu těsně nad parterem.
export const PLAQUE_CENTER = 3.8;
export const PLAQUE_OFFSET = 0.065;
export const CORNER_REACH = 34;
const INSET = PLAQUE_WIDTH / 2 + 0.22;
const NOT_STREETS = new Set(['motorway', 'trunk', 'steps', 'crossing', 'square', 'service_minor', 'path', 'cycleway', 'track', 'bridleway']);

export interface StreetArm {
  name: string; dx: number; dz: number; width: number; length: number;
  pointAt: (along: number) => { x: number; z: number };
}
export interface StreetJunction { x: number; z: number; arms: StreetArm[] }
export interface CornerWall { ax: number; az: number; dx: number; dz: number; nx: number; nz: number; /** délka stěny */ len: number }
export interface StreetPlaque {
  name: string; x: number; z: number; nx: number; nz: number;
  /** Ulice na protější straně tabule, pro kontrolu volného výhledu na stěnu. */
  roadX: number; roadZ: number;
}

/** Do dílu patří uzel, ne hrana: hranice dílů (i na záporných souřadnicích) se nepřekrývají. */
export function streetJunctions(g: RoadGraph, x0: number, z0: number, size: number, passages?: ReadonlySet<number>): StreetJunction[] {
  const d = g.d, nodes = new Set<number>();
  for (const e of g.edgesNear(x0 + size / 2, z0 + size / 2, size / 2, (e) => !!g.nameOf(e))) {
    for (const n of [d.edges.a[e], d.edges.b[e]]) {
      const x = d.nodes.x[n], z = d.nodes.z[n];
      if (x >= x0 && x < x0 + size && z >= z0 && z < z0 + size) nodes.add(n);
    }
  }
  const junctions: StreetJunction[] = [];
  for (const n of nodes) {
    const x = d.nodes.x[n], z = d.nodes.z[n], arms: StreetArm[] = [];
    for (let k = g.adjStart[n]; k < g.adjStart[n + 1]; k++) {
      const e = g.adjEdge[k], name = g.nameOf(e)?.normalize('NFC').trim().replace(/\s+/g, ' '), w = g.wayOf(e);
      if (!name || (d.edges.flags[e] & EDGE.BRIDGE) || (d.ways.flags[w] & WAY.ROUNDABOUT) || passages?.has(d.ways.id[w])) continue;
      const cls = g.className(e);
      if (NOT_STREETS.has(cls) || cls.endsWith('_link')) continue;
      const length = d.edges.len[e], forward = d.edges.a[e] === n;
      const pointAt = (along: number) => g.pointAt(e, forward ? along : length - along);
      const p = pointAt(Math.min(5, length));
      const dx = p.x - x, dz = p.z - z, len = Math.hypot(dx, dz);
      if (len >= 0.3) arms.push({ name, dx: dx / len, dz: dz / len, width: d.ways.w[w], length, pointAt });
    }
    if (new Set(arms.map((a) => a.name)).size >= 2) junctions.push({ x, z, arms });
  }
  return junctions;
}

/** Z obou stran skutečného rohu vytvoří možné úseky fasády. Skip např. otevřená hrana podloubí. */
export function cornerWalls(p: ArrayLike<number>, skip: (edge: number, lo: number, hi: number) => boolean = () => false): CornerWall[] {
  const n = p.length / 2, winding = Math.sign(ringArea(p)), out: CornerWall[] = [];
  if (!winding) return out;
  for (let i = 0; i < n; i++) {
    const a = i * 2, prev = ((i + n - 1) % n) * 2, next = ((i + 1) % n) * 2;
    const px = p[prev] - p[a], pz = p[prev + 1] - p[a + 1], pl = Math.hypot(px, pz);
    const qx = p[next] - p[a], qz = p[next + 1] - p[a + 1], ql = Math.hypot(qx, qz);
    // Vnitřní lom dvora ani téměř rovná stěna s mezilehlými vrcholy nejsou nároží.
    if (!pl || !ql || winding * (qx * pz - qz * px) <= 0 || (px * qx + pz * qz) < -0.95 * pl * ql) continue;
    const add = (dx: number, dz: number, len: number, edge: number, reverse: boolean) => {
      const center = reverse ? len - INSET : INSET;
      if (len < 2 * INSET || skip(edge, center - PLAQUE_WIDTH / 2, center + PLAQUE_WIDTH / 2)) return;
      const s = reverse ? -winding : winding;
      out.push({ ax: p[a], az: p[a + 1], dx, dz, nx: s * dz, nz: -s * dx, len });
    };
    add(qx / ql, qz / ql, ql, i, false);
    add(px / pl, pz / pl, pl, prev / 2, true);
  }
  return out;
}

/** Roh, který zakrývá portál: tabule se může posunout podél téže stěny po kroku 0,4 m až za něj. */
export function pastPortal<W extends CornerWall>(wall: W, covered: (x: number, z: number) => boolean): W[] {
  const at = (k: number): boolean => [-PLAQUE_WIDTH / 2, 0, PLAQUE_WIDTH / 2].some((d) => covered(wall.ax + wall.dx * (k + INSET + d), wall.az + wall.dz * (k + INSET + d)));
  const out = [wall];
  if (!at(0)) return out;
  for (let k = 0.4; k <= wall.len - 2 * INSET; k += 0.4) if (!at(k)) out.push({ ...wall, ax: wall.ax + wall.dx * k, az: wall.az + wall.dz * k, len: wall.len - k });
  return out;
}

/** Nejbližší použitelné nároží pro každé rameno; nejvýše dvě různá ramena téhož názvu. */
export function placeStreetPlaques<W extends CornerWall>(
  { x: jx, z: jz, arms }: StreetJunction,
  walls: readonly W[],
  usable: (p: StreetPlaque, wall: W) => boolean = () => true,
): StreetPlaque[] {
  const picks: { plaque: StreetPlaque; arm: StreetArm; score: number }[] = [];
  for (const arm of arms) {
    let best = CORNER_REACH ** 2, pick: StreetPlaque | undefined;
    for (const w of walls) {
      const ox = w.ax - jx, oz = w.az - jz, score = ox * ox + oz * oz;
      if (score >= best || Math.abs(w.dx * arm.dx + w.dz * arm.dz) < 0.76) continue;
      const x = ox + w.dx * INSET, z = oz + w.dz * INSET;
      const along = x * arm.dx + z * arm.dz;
      if (along < -0.5 || along > arm.length + 0.5) continue;
      const road = arm.pointAt(Math.max(0, Math.min(arm.length, along)));
      const dx = road.x - (jx + x), dz = road.z - (jz + z);
      const side = Math.hypot(dx, dz);
      if (side > Math.max(12, arm.width / 2 + 8) || dx * w.nx + dz * w.nz < Math.max(0.7, side * 0.66)) continue;
      const plaque = { name: arm.name, x: jx + x, z: jz + z, nx: w.nx, nz: w.nz, roadX: road.x, roadZ: road.z };
      if (usable(plaque, w)) { pick = plaque; best = score; }
    }
    if (pick) picks.push({ plaque: pick, arm, score: best });
  }
  const out: typeof picks = [];
  for (const p of picks.sort((a, b) => a.score - b.score)) {
    const sameName = out.filter((q) => p.plaque.name === q.plaque.name);
    if (sameName.length >= 2 || sameName.some((q) => q.arm.dx * p.arm.dx + q.arm.dz * p.arm.dz > -0.35)) continue;
    if (out.some((q) => plaquesOverlap(p.plaque, q.plaque))) continue;
    out.push(p);
  }
  return out.map((p) => p.plaque);
}

type FacadePoint = Pick<StreetPlaque, 'x' | 'z' | 'nx' | 'nz'> & { y: number };
export type AddressPlate = FacadePoint & { blue: boolean };
type ShopPlate = FacadePoint & { width: number; awning: boolean };

/** Zkouší i šikmou/sousední stěnu. Štít je před tabulí a markýza může z nároží zasahovat k druhému průčelí. */
function hitsFixture(p: FacadePoint, s: FacadePoint, width: number, lo: number, hi: number, depth: number): boolean {
  const y = p.y - s.y, gap = 0.035;
  if (y + PLAQUE_HEIGHT / 2 + gap < lo || y - PLAQUE_HEIGHT / 2 - gap > hi) return false;
  // Překryv půdorysů: šířková a normálová osa obou prvků. Hloubka štítu/markýzy se měří od zdi.
  const dx = s.x + s.nx * depth / 2 - p.x - p.nx * PLAQUE_OFFSET;
  const dz = s.z + s.nz * depth / 2 - p.z - p.nz * PLAQUE_OFFSET;
  const separates = (x: number, z: number) => Math.abs(dx * x + dz * z) >
    (PLAQUE_WIDTH / 2) * Math.abs(p.nz * x - p.nx * z) + (width / 2) * Math.abs(s.nz * x - s.nx * z)
    + (depth / 2) * Math.abs(s.nx * x + s.nz * z) + gap;
  // U rovnoběžných tabulek na stejné zdi kontrolujeme vizuální překryv bez ohledu na pár cm odsazení.
  const sameWall = p.nx * s.nx + p.nz * s.nz > 0.99
    && Math.abs((s.x - p.x) * p.nx + (s.z - p.z) * p.nz) < 0.10;
  return !separates(p.nz, -p.nx) && !separates(s.nz, -s.nx)
    && (sameWall || (!separates(p.nx, p.nz) && !separates(s.nx, s.nz)));
}

export function plaqueHitsShop(p: FacadePoint, s: ShopPlate): boolean {
  // Obálky podle ShopSigns: čelo až 0,54 m nad kotvou, plátno vyčnívá až 1,15 m.
  return hitsFixture(p, s, s.width, 0, 0.54, 0.12) || (s.awning && hitsFixture(p, s, s.width, -0.62, -0.02, 1.15));
}

export function plaqueHitsAddress(p: FacadePoint, s: AddressPlate): boolean {
  const h = s.blue ? 0.10 : 0.125;
  return hitsFixture(p, s, s.blue ? 0.25 : 0.32, -h, h, 0.029);
}

/** Tatáž tabule na rozděleném uzlu, nebo různé názvy na stejném kousku zdi. */
export function plaquesOverlap(a: StreetPlaque, b: StreetPlaque): boolean {
  const r = a.name === b.name ? 4 : PLAQUE_WIDTH + 0.12;
  return (a.x - b.x) ** 2 + (a.z - b.z) ** 2 < r * r && a.nx * b.nx + a.nz * b.nz > 0.82;
}

// Ručně doložené popisky TĚCHTO nároží, ne náhrada plošných hranic čtvrtí.
// Předlohy jsou v docs/visuals/ulicni-tabule.md; graf samotný označení čtvrti nenese.
const districts = [
  { name: 'Liliová', point: toLocal(50.0861245, 14.4162655), text: 'STARÉ MĚSTO – PRAHA 1' },
  { name: 'Vinohradská', point: toLocal(50.0780584, 14.4362457), text: 'VINOHRADY – PRAHA 2' },
  { name: 'Křižíkova', point: toLocal(50.0927189, 14.4521682), text: 'KARLÍN – PRAHA 8' },
];
export function plaqueDistrict({ name, x, z }: StreetPlaque): string {
  return districts.find((d) => d.name === name && (d.point[0] - x) ** 2 + (d.point[1] - z) ** 2 < 27 ** 2)?.text ?? '';
}

/** Před zalomením změří šířku skutečných znaků. Jedno dlouhé slovo se jen zúží, nikdy neusekne. */
export function streetNameLines(name: string, measure: (text: string) => number, maxWidth: number): string[] {
  const words = name.replace(/[Ⅰ-ⅿ]/g, (digit) => digit.normalize('NFKC')).normalize('NFC').trim().toLocaleUpperCase('cs-CZ').split(/\s+/);
  const line = words.join(' ');
  if (words.length < 2 || measure(line) <= maxWidth) return [line];
  let best = Infinity, lines = [line];
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
    const score = Math.max(measure(a), measure(b)) + (i === 1 && a.length <= 2 ? maxWidth * 0.25 : 0);
    if (score < best) { best = score; lines = [a, b]; }
  }
  return lines;
}
