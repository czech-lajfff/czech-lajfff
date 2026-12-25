import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pointInRing, ringArea } from '../../src/core/util';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { frontageRoadGap, type PlacedBuilding } from '../../src/world/buildingGeometry';

const SHOP_STREET_REACH = 14;
const SHOP_STREET_TYPES = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'pedestrian']);

function referenceFrontageRoadGap(info: PlacedBuilding, edge: number, roads: readonly { p: ArrayLike<number>; w: number; t?: string; crowded?: boolean }[], placed: readonly PlacedBuilding[]): number {
  const p = info.rec.p, next = (edge + 1) % (p.length / 2);
  const ax = p[edge * 2], az = p[edge * 2 + 1], bx = p[next * 2], bz = p[next * 2 + 1];
  const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
  if (!length) return Infinity;
  const sign = ringArea(p) > 0 ? 1 : -1, nx = sign * dz / length, nz = -sign * dx / length;
  const x = (ax + bx) / 2, z = (az + bz) / 2;
  let nearest = Infinity;
  for (const road of roads) {
    if (!road.crowded || (road.t && !SHOP_STREET_TYPES.has(road.t))) continue;
    for (let k = 0; k + 3 < road.p.length; k += 2) {
      const rx = road.p[k + 2] - road.p[k], rz = road.p[k + 3] - road.p[k + 1], l2 = rx * rx + rz * rz;
      if (!l2 || Math.abs((dx * rx + dz * rz) / (length * Math.sqrt(l2))) < 0.5) continue;
      const t = Math.max(0, Math.min(1, ((x - road.p[k]) * rx + (z - road.p[k + 1]) * rz) / l2));
      const vx = road.p[k] + t * rx - x, vz = road.p[k + 1] + t * rz - z;
      if (vx * nx + vz * nz <= 0.1) continue;
      const dist = Math.hypot(vx, vz), gap = Math.max(0, dist - road.w / 2);
      if (gap > SHOP_STREET_REACH || gap >= nearest) continue;
      const endX = x + vx * gap / dist, endZ = z + vz * gap / dist;
      const tx = endX - x, tz = endZ - z;
      const obscured = placed.some(other => {
        if (other === info) return false;
        const ring = other.rec.p;
        if (pointInRing(x + nx * 0.05, z + nz * 0.05, ring)) return true;
        for (let j = 0; j < ring.length; j += 2) {
          const k = (j + 2) % ring.length, ex = ring[k] - ring[j], ez = ring[k + 1] - ring[j + 1];
          const det = tx * ez - tz * ex;
          if (Math.abs(det) < 1e-9) continue;
          const qx = ring[j] - x, qz = ring[j + 1] - z;
          const along = (qx * ez - qz * ex) / det, across = (qx * tz - qz * tx) / det;
          if (along > 0.001 && along < 1 && across >= 0 && across <= 1) return true;
        }
        return false;
      });
      if (!obscured) nearest = gap;
    }
  }
  return nearest;
}


function boxesOf(placed: readonly PlacedBuilding[]): number[][] {
  return placed.map(({ rec: { p } }) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
    return [x0 - 4, x1 + 4, z0 - 4, z1 + 4];
  });
}
function compare(placed: PlacedBuilding[], roads: { p: ArrayLike<number>; w: number; t?: string; crowded?: boolean }[]) {
  const boxes = boxesOf(placed);
  for (const info of placed) for (let edge = 0; edge < info.rec.p.length / 2; edge++) {
    expect(frontageRoadGap(info, edge, roads, placed, boxes)).toBe(referenceFrontageRoadGap(info, edge, roads, placed));
  }
}
describe('frontageRoadGap proti původnímu výpočtu', () => {
  it('zachová výsledky na reálné dlaždici centra', () => {
    const tile = decodeTile(readFileSync('public/data/world/t_0_0.bin'));
    const placed = tile.buildings.map(rec => ({ rec, base: 0, top: rec.h }));
    const roads = tile.roads.map(road => ({ ...road, crowded: true }));
    expect(placed.length).toBeGreaterThan(0);
    expect(roads.length).toBeGreaterThan(0);
    compare(placed, roads);
  });
  it('zachová výsledky na 500 deterministických sadách domů a ulic', () => {
    let seed = 0x726f6164;
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    for (let trial = 0; trial < 500; trial++) {
      const placed = Array.from({ length: 5 }, (_, id) => {
        const x = random() * 60 - 30, z = random() * 60 - 30, w = 2 + random() * 12, h = 2 + random() * 12;
        return { rec: { id, h: 12, p: Float32Array.of(x, z, x + w, z, x + w, z + h, x, z + h) }, base: 0, top: 12 } as PlacedBuilding;
      });
      const roads = Array.from({ length: 8 }, () => {
        const x = random() * 70 - 35, z = random() * 70 - 35;
        return { p: Float32Array.of(x, z, x + random() * 30 - 15, z + random() * 30 - 15), w: 2 + random() * 8, t: 'residential', crowded: true };
      });
      compare(placed, roads);
    }
  });
});
