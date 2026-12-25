import type { BuildingRec, LodBuilding } from '../data/types';
import type { IprFace } from '../data/ipr3d';
import { fitIprRoof, type IprRoof } from './iprRoof';
import type { PlacedBuilding } from './buildingGeometry';

// Obrys OSM a jeho část po odečtení ve stavbě světa. Pořadí vrcholů
// přehledu pochází z lod.bin, v obou úrovních kreslíme původní detail.
export const sharedParts = [
  { tx: -3, tz: 1, id: 30475393, overview: [0, 1, 2, 4, 5, 6] },
  { tx: -3, tz: 0, id: 581974956, overview: [0, 2, 3, 4] },
];

type Side = { rec: BuildingRec; overview: LodBuilding[]; base: number; top: number };
type Join = IprRoof['joins'][number];

export function fitSharedRoof(parts: Side[], faces: IprFace[]): PlacedBuilding[] | undefined {
  if (parts.length !== 2 || faces.some(f => f.kind !== 1)) return;
  const roofs: PlacedBuilding[] = [];
  for (const { id, overview } of sharedParts) {
    const side = parts.find(p => p.rec.id === id);
    if (!side) return;
    const { rec, base, top } = side;
    const matches = side.overview.filter(b => b.id === (id >>> 0));
    const lod = matches[0];
    if (matches.length !== 1 || lod.h !== rec.h || lod.t !== rec.t || rec.minH || rec.holes?.length ||
        lod.p.length !== 2 * overview.length || overview.some((j, i) =>
          lod.p[2 * i] !== rec.p[2 * j] || lod.p[2 * i + 1] !== rec.p[2 * j + 1])) return;
    const iprRoof = fitIprRoof(rec, faces, base);
    if (!iprRoof || iprRoof.risers.length || iprRoof.farRisers.length) return;
    roofs.push({ rec, base, top, iprRoof });
  }

  // Jediná přesně opačná hrana. Bez ní zůstávají obě původní fasády.
  const [a, b] = roofs.map(p => p.rec.p);
  const same = (i: number, j: number) => a[i % a.length] === b[j % b.length] &&
    a[(i + 1) % a.length] === b[(j + 1) % b.length];
  const edges = [];
  for (let i = 0; i < a.length; i += 2) for (let j = 0; j < b.length; j += 2) {
    if (same(i, j + 2) && same(i + 2, j)) edges.push([i, j]);
  }
  if (edges.length !== 1) return;
  const [i, j] = edges[0];
  const x = a[i], z = a[i + 1], dx = a[(i + 2) % a.length] - x, dz = a[(i + 3) % a.length] - z;
  const end = dx * dx + dz * dz;
  const along = ([u, , v]: number[]) => (u - x) * dx + (v - z) * dz;
  // Jen chyba průsečíku v double. Shodu konců XYZ posuzujeme přesně
  // v reprezentaci odeslané do bufferu, včetně obou smíšených LOD.
  const on = (p: number[]) => Math.abs((p[0] - x) * dz - (p[2] - z) * dx) < 1e-8 &&
    along(p) >= -1e-8 && along(p) <= end + 1e-8;
  const inside = (e: Join) => on(e.a) && on(e.b);
  let profile: string | undefined;
  for (const [k, item] of roofs.entries()) {
    const roof = item.iprRoof!;
    for (const field of ['joins', 'farJoins'] as const) {
      const pairs = roof[field].filter(inside).map(({ a, b }) => along(a) < along(b) ? [a, b] : [b, a])
        .sort((a, b) => along(a[0]) - along(b[0]));
      if (!pairs.length || Math.abs(along(pairs[0][0])) > 1e-8 ||
          Math.abs(along(pairs[pairs.length - 1][1]) - end) > 1e-8) return;
      const keys = pairs.map(pair => pair.map(p => p.map(Math.fround).join()));
      if (keys.some(([u, v], n) => u === v || (n && u !== keys[n - 1][1]))) return;
      const signature = JSON.stringify(keys);
      if (profile && profile !== signature) return;
      profile = signature;
      roof[field] = roof[field].filter(e => !inside(e));
    }
    roof.internalEdge = (k ? j : i) / 2;
  }
  return roofs;
}
