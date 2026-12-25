import { describe, expect, it } from 'vitest';
import { collection } from '../../src/interiors/museum';
import { roomPlan } from '../../src/interiors/roomPlan';
import { onLand } from '../../src/interiors/ultra/roomMuseum';
import { buildRoom } from '../../src/interiors/ultra/ultraRoom';

describe('muzeum Ultra', () => {
  for (const [name, seed] of [['Národní muzeum', 1], ['Technické muzeum', 216], ['Sbírka map', 7], ['Anežský klášter', 3]] as const) it(`${name}: platná geometrie, vitríny a pokladna na kolizích běžného sálu, zavěšený kus nad hlavami`, () => {
    const { W, D } = roomPlan('museum', seed), H = 9, r = buildRoom('museum', { W, D, H, seed, tables: [], exhibits: collection(name, seed) }), wrong: string[] = [];
    let triangles = 0;
    for (const b of [r.shell, r.solid, r.glass, r.lamps]) {
      triangles += b.triangles;
      expect(b.pos.every(Number.isFinite)).toBe(true); expect(b.nor.every(Number.isFinite)).toBe(true);
      for (let i = 0; i < b.pos.length; i += 3) { const [x, y, z] = b.pos.slice(i, i + 3); if (Math.abs(x) > W / 2 + 0.1 || Math.abs(z) > D / 2 + 0.1 || y < -0.1 || y > H + 0.1) wrong.push(`mimo ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`); }
    }
    const boxes = [[-W / 4, D / 2 - 4.4, W / 4, D / 2 - 3.6], ...Array.from({ length: 8 }, (_, i) => { const x = (i % 2 ? 1 : -1) * W * 0.3, z = -D / 2 + 5 + Math.floor(i / 2) * 6; return [x - 0.7, z - 0.7, x + 0.7, z + 0.7]; })];
    for (const b of [r.solid, r.glass, r.lamps]) for (let i = 0; i < b.pos.length; i += 3) {
      const [x, y, z] = b.pos.slice(i, i + 3);
      if (y < 2.4 && !boxes.some(([x0, z0, x1, z1]) => x > x0 - 0.1 && x < x1 + 0.1 && z > z0 - 0.1 && z < z1 + 0.1)) wrong.push(`průchod ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`);
    }
    // exponáty se vejdou pod sklo
    for (let i = 0; i < r.solid.pos.length; i += 3) { const [x, y, z] = r.solid.pos.slice(i, i + 3); for (const [x0, z0, x1, z1] of boxes.slice(1)) if (y > 1.06 && y < 2.4 && x > x0 - 0.1 && x < x1 + 0.1 && z > z0 - 0.1 && z < z1 + 0.1 && y > 2.0) wrong.push(`nad vitrínou ${y.toFixed(2)}`); }
    expect([...new Set(wrong)].slice(0, 12)).toEqual([]);
    expect(triangles).toBeLessThan(1_500_000);
    console.log(name, triangles);
    expect(r.lights.length).toBeLessThanOrEqual(8);
  });
  it('glóbus má pevninu tam, kde patří', () => {
    for (const [lon, lat] of [[14.4, 50.1], [25, 0], [-100, 40], [-55, -10], [135, -25], [100, 60]]) expect(onLand(lon, lat), `${lon} ${lat}`).toBe(true);
    for (const [lon, lat] of [[-40, 30], [-150, 0], [80, -30], [170, 20]]) expect(onLand(lon, lat), `${lon} ${lat}`).toBe(false);
  });
});
