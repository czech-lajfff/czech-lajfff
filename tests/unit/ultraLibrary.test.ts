import { preparedTest } from '../lib/preparedTest';
import { expect } from 'vitest';
import { KLEMENTINUM_HALL } from '../../src/interiors/klementinumPlan';
import { buildRoom } from '../../src/interiors/ultra/ultraRoom';

preparedTest('knihovní sál Klementina v Ultra: platná geometrie v rozměrech sálu, prostor návštěvníka je volný', 1, function* () {
  const { width: W, length: D, crownHeight: H } = KLEMENTINUM_HALL, r = buildRoom('library', { W, D, H, seed: 1722, tables: [] }), wrong: string[] = [];
  yield;
  let triangles = 0;
  for (const b of [r.shell, r.solid, r.glass, r.lamps]) {
    triangles += b.triangles;
    let finite = true;
    for (const v of b.pos) finite &&= Number.isFinite(v); for (const v of b.nor) finite &&= Number.isFinite(v);
    expect(finite).toBe(true);
    for (let i = 0; i < b.pos.length; i += 3) {
      const x = b.pos[i], y = b.pos[i + 1], z = b.pos[i + 2];
      if (Math.abs(x) > W / 2 + 0.05 || Math.abs(z) > D / 2 + 0.05 || y < -0.1 || y > H + 0.05) wrong.push(`mimo ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`);
      // návštěvník smí stát mezi šňůrou a dveřmi
      if (Math.abs(x) < 2.05 && z > 15.4 && z < 18.75 && y > 0.05 && y < 2.2) wrong.push(`průchod ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`);
    }
  }
  expect([...new Set(wrong)].slice(0, 12)).toEqual([]);
  console.log(triangles);
  expect(triangles).toBeLessThan(1_500_000);
  expect(r.lights.length).toBeLessThanOrEqual(8);
});
