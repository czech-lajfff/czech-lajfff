import { readFileSync } from 'node:fs';
import { Matrix4, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { RAIL_YARDS, railPlatformAt } from '../../src/roads/railYards';
import { curveTracks } from '../../src/roads/trackCurves';
import { TOWERS } from '../../src/world/landmarkRules';
import { feet, FOOT } from '../../src/world/stationHallPlan';

const site = TOWERS.find((t) => t.key === 'stationHall')!, frame = new Matrix4().makeRotationY(-site.a!).setPosition(site.c[0], 0, site.c[1]), back = frame.clone().invert();
const distance = (p: ArrayLike<number>, x: number, z: number): number => {
  let best = Infinity;
  for (let i = 2; i < p.length; i += 2) { const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], t = Math.max(0, Math.min(1, ((x - p[i - 2]) * dx + (z - p[i - 1]) * dz) / (dx * dx + dz * dz || 1))); best = Math.min(best, Math.hypot(x - p[i - 2] - dx * t, z - p[i - 1] - dz * t)); }
  return best;
};

it('patky kolejové haly stojí na nástupištích, dál od hrany než průchod cestujících, a mimo stožáry', () => {
  const tracks = curveTracks([[1, 0], [2, 0], [1, 1], [2, 1]].flatMap(([x, z]) => decodeTile(readFileSync(`public/data/world/t_${x}_${z}.bin`)).rails).filter((r) => r.t === 'rail').map((r) => r.p));
  const platforms = RAIL_YARDS[0].platforms, masts = platforms.flatMap((p) => p.lamps).map(([x, z]) => new Vector3(x, 0, z).applyMatrix4(back));
  let edge = Infinity, track = Infinity, mast = Infinity, off = 0;
  for (const [x, z] of feet()) {
    for (const m of masts) mast = Math.min(mast, Math.max(Math.abs(m.x - x) - FOOT.w / 2, Math.abs(m.z - z) - FOOT.d / 2));
    for (const a of [-0.5, 0.5]) for (const b of [-0.5, 0.5]) {
      const q = new Vector3(x + a * FOOT.w, 0, z + b * FOOT.d).applyMatrix4(frame), p = railPlatformAt(q.x, q.z);
      for (const t of tracks) track = Math.min(track, distance(t, q.x, q.z));
      // nejjižnější vazba 1. nástupiště stojí za jeho koncem, mimo koleje
      if (!p) { off++; continue; }
      for (const o of [0, 2]) edge = Math.min(edge, distance(p.rows.flatMap((r) => [r[o], r[o + 1]]), q.x, q.z));
    }
  }
  console.log('patky haly:', { hrana: edge, kolej: track, stozar: mast, mimo: off / 4 });
  expect(off).toBeLessThanOrEqual(8); expect(edge).toBeGreaterThan(1.1); expect(track).toBeGreaterThan(2.7); expect(mast).toBeGreaterThan(0.4);
});
