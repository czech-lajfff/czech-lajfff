import { wings } from '../data/roofWings.json';
import { links } from '../data/roofWingsLinks.json';

type Wing = typeof wings[keyof typeof wings];
const byId = new Map(Object.entries(wings).map(([key, wing]) => [links[key as keyof typeof links], wing]));
export const hasMeasuredWing = (id: number) => byId.has(id);
export const hasLowerWing = (id: number) => {
  const wing = byId.get(id);
  return !!wing && 'lower' in wing && wing.lower;
};
type Outline = { id: number; p: ArrayLike<number>; holes?: Float32Array[]; whole?: ArrayLike<number> };

/** Jediný přímý řez mimo dvory. Uložený LOD už obsahuje oba díly bez příznaků, proto rozhoduje poloha. */
export function measuredWing<T extends Outline>(b: T, buildings: T[]): Wing | undefined {
  const wing = byId.get(b.id);
  if (!wing) return;
  const measuredLow = 'lower' in wing && wing.lower;
  const { nx, nz, limit } = wing, { p, holes } = b;
  const side = (r: ArrayLike<number>, i: number) => nx * r[i] + nz * r[i + 1] - limit;
  const low: number[] = [], high: number[] = [];
  let cuts = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const a = side(p, j), d = side(p, i);
    if ((a < 0) !== (d < 0)) {
      const t = a / (a - d), x = p[j] + t * (p[i] - p[j]), z = p[j + 1] + t * (p[i + 1] - p[j + 1]);
      low.push(x, z);
      high.push(x, z);
      cuts++;
    }
    (d < 0 ? high : low).push(p[i], p[i + 1]);
  }
  if (!cuts) return Boolean(low.length) === measuredLow ? wing : undefined;
  // Zaokrouhlení v lod.bin na decimetry může nechat hranu nepatrně za řezem.
  const sides = Array.from({ length: p.length / 2 }, (_, i) => side(p, 2 * i));
  const tolerance = 0.11 * Math.hypot(nx, nz);
  if (Math.max(...sides) <= tolerance) return measuredLow ? undefined : wing;
  if (Math.min(...sides) >= -tolerance) return measuredLow ? wing : undefined;
  if (cuts !== 2) return;
  const upper: Float32Array[] = [], lower: Float32Array[] = [];
  for (const hole of holes ?? []) {
    const above = side(hole, 0) < 0;
    for (let i = 2; i < hole.length; i += 2) if ((side(hole, i) < 0) !== above) return;
    (above ? upper : lower).push(hole);
  }
  // Zachovat indexy ostatních domů i společnou čtvrtinu dlaždice. Nový díl zpracuje stejná smyčka.
  b.whole = p;
  b.p = Float32Array.from(low);
  b.holes = lower.length ? lower : undefined;
  buildings.push({ ...b, p: Float32Array.from(high), holes: upper.length ? upper : undefined });
  return measuredLow ? wing : undefined;
}
