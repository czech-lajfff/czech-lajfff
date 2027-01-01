import { splits as levels, wings } from '../data/roofWings.json';
import { links, splits } from '../data/roofWingsLinks.json';

type Wing = typeof wings[keyof typeof wings];
type SplitCut = (typeof splits.uStudanky & { outline?: never; lodOutline?: never }) | typeof splits.vladimirova;
type Split = SplitCut & typeof levels[keyof typeof levels];
const byId = new Map(Object.entries(wings).map(([key, wing]) => [links[key as keyof typeof links], wing]));
const splitById = new Map<number, Split>(Object.entries(splits).map(([key, cut]) => [cut.id, { ...cut, ...levels[key as keyof typeof splits] }]));
export const hasSplitWings = (id: number) => splitById.has(id);
export const hasMeasuredWing = (id: number) => byId.has(id) || hasSplitWings(id);
export const hasLowerWing = (id: number) => {
  const wing = byId.get(id);
  return hasSplitWings(id) || !!wing && 'lower' in wing && wing.lower;
};
type Outline = { id: number; p: ArrayLike<number>; holes?: Float32Array[]; whole?: ArrayLike<number> };

function splitRing(p: ArrayLike<number>, side: (x: number, z: number) => number) {
  const low: number[] = [], high: number[] = [], joins: [number, number][] = [];
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const a = side(p[j], p[j + 1]), d = side(p[i], p[i + 1]);
    if ((a < 0) !== (d < 0)) {
      const t = a / (a - d), x = p[j] + t * (p[i] - p[j]), z = p[j + 1] + t * (p[i + 1] - p[j + 1]);
      low.push(x, z);
      high.push(x, z);
      joins.push([x, z]);
    }
    (d < 0 ? high : low).push(p[i], p[i + 1]);
  }
  return { low, high, joins };
}

/** Hřeben vyššího dílu v rastru, se dvěma plochami omezenými vlastním okapem. */
export function splitRidge(b: Outline & { rise?: number }): { p: number[]; first: number }[] | undefined {
  const high = splitById.get(b.id)?.high;
  if (!b.rise || b.holes?.length || !high || !('ridge' in high)) return;
  const [ax, az, bx, bz] = high.ridge;
  const dot = (x: number, z: number) => (bx - ax) * (x - ax) + (bz - az) * (z - az);
  const cut = splitRing(b.p, (x, z) => (bx - ax) * (z - az) - (bz - az) * (x - ax));
  if (cut.joins.length !== 2) return;
  const ends = cut.joins.map(([x, z]) => dot(x, z));
  if (Math.min(...ends) >= 0 || Math.max(...ends) <= dot(bx, bz)) return;
  const panels = [];
  for (const p of [cut.low, cut.high]) {
    const i = p.findIndex((x, k) => k % 2 === 0 && cut.joins.some(([u, v]) => x === u && p[k + 1] === v) &&
      cut.joins.some(([u, v]) => p[(k + 2) % p.length] === u && p[(k + 3) % p.length] === v));
    if (i < 0) return;
    const points = dot(p[i], p[i + 1]) < 0 ? [ax, az, bx, bz] : [bx, bz, ax, az];
    p.splice(i + 2, 0, ...points);
    panels.push({ p, first: (i + 2) / 2 });
  }
  return panels;
}

/** Konce řezu se v mezivýsledku LOD zaokrouhlují na decimetry. */
export function splitWingEdge(id: number, ax: number, az: number, bx: number, bz: number): boolean {
  const cut = splitById.get(id);
  if (!cut) return false;
  const { nx, nz, limit } = cut;
  return Math.abs(nx * ax + nz * az - limit) <= 0.08 && Math.abs(nx * bx + nz * bz - limit) <= 0.08;
}

function matchesOutline(p: ArrayLike<number>, known: readonly number[], tolerance: number): boolean {
  return p.length === known.length && known.every((value, i) => Math.abs(value - p[i]) < tolerance);
}

/** Jediný přímý řez mimo dvory. Uložený LOD už obsahuje oba díly bez příznaků, proto rozhoduje poloha. */
export function measuredWing<T extends Outline>(b: T, buildings: T[]): { asl: number; rise: number } | undefined {
  const wing = splitById.get(b.id) ?? byId.get(b.id);
  if (!wing) return;
  const measuredLow = 'lower' in wing && wing.lower;
  const level = (low: boolean) => 'low' in wing ? (low ? wing.low : wing.high) : low === measuredLow ? wing : undefined;
  const { nx, nz, limit } = wing;
  const side = (x: number, z: number) => nx * x + nz * z - limit;
  if ('outline' in wing && !b.whole) {
    // Jen známý zjednodušený obrys nebo jeho již rozdělené a zaokrouhlené díly.
    // Kresba LOD1 tak kopíruje stejný okap i roviny jako pochozí střecha detailu.
    const original = Float32Array.from(wing.outline!);
    if (matchesOutline(b.p, wing.lodOutline!, 0.001)) b.p = original;
    else {
      const { low, high } = splitRing(original, side);
      if (matchesOutline(b.p, low, 0.051)) { b.p = Float32Array.from(low); return level(true); }
      if (matchesOutline(b.p, high, 0.051)) { b.p = Float32Array.from(high); return level(false); }
    }
  }
  const { p, holes } = b;
  const { low, high, joins } = splitRing(p, side);
  if (!joins.length) return level(Boolean(low.length));
  // Zaokrouhlení v lod.bin na decimetry může nechat hranu nepatrně za řezem.
  const sides = Array.from({ length: p.length / 2 }, (_, i) => side(p[2 * i], p[2 * i + 1]));
  const tolerance = 0.11 * Math.hypot(nx, nz);
  if (Math.max(...sides) <= tolerance) return level(false);
  if (Math.min(...sides) >= -tolerance) return level(true);
  if (joins.length !== 2) return;
  const upper: Float32Array[] = [], lower: Float32Array[] = [];
  for (const hole of holes ?? []) {
    const above = side(hole[0], hole[1]) < 0;
    for (let i = 2; i < hole.length; i += 2) if ((side(hole[i], hole[i + 1]) < 0) !== above) return;
    (above ? upper : lower).push(hole);
  }
  // Zachovat indexy ostatních domů i společnou čtvrtinu dlaždice. Nový díl zpracuje stejná smyčka.
  b.whole = p;
  b.p = Float32Array.from(low);
  b.holes = lower.length ? lower : undefined;
  buildings.push({ ...b, p: Float32Array.from(high), holes: upper.length ? upper : undefined });
  return level(true);
}
