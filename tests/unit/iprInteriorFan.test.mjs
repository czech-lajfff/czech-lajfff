import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { fitIprRoof } from '../../src/world/iprRoof';
import { cross } from '../../tools/ipr-3d/geometry.mjs';
import { interiorFans } from '../../tools/ipr-3d/interior-fan.mjs';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';

const ring = [[0, 10, 0], [4, 10, 0], [4, 10, 4], [0, 10, 4]];
const fan = (y = 10) => ring.map((a, i) => ({
  kind: 1, points: [a, ring[(i + 1) % ring.length], [2, y, .002]],
}));

it('nahradí uzavřený vějíř při zachování celého obvodu i nezávislého detailu', () => {
  const detail = { kind: 2, points: [[0, 10, 0], [0, 11, 0], [1, 10, 0]] };
  const out = interiorFans([...fan(10.0004), detail], 1000);
  expect(out).toContain(detail);
  const ts = out.filter(f => f.kind === 1).map(f => f.points);
  expect(ts).toHaveLength(2);
  expect(coverage(ts).overlap).toBe(0);
  for (const [i, p] of ring.entries()) {
    expect(ts.filter(t => t.some((v, j) => v === p && t[(j + 1) % 3] === ring[(i + 1) % 4]))).toHaveLength(1);
  }
  for (const t of ts) expect(-cross(t)[1]).toBe(16);
});

it('nesmaže hřeben, neuzavře otvor, nerozpojí stupeň ani neodstraní nepodložený sklad', () => {
  const open = fan().slice(0, 3);
  const step = fan();
  step[2].points[2][1] += .2;
  const [wedge] = fan();
  const back = { kind: 1, points: [...wedge.points].reverse() };
  for (const input of [fan(10.1), open, step, [wedge, back], [...fan(), wedge]]) {
    expect(() => interiorFans(input, 1000)).toThrow();
  }
});

it.each([[-4, 4542, 86194], [-5, 804, 559155095]])(
  'D110 slot %i / %i zachová i krátký skutečný díl výplně v obou LOD', (tx, slot, id) => {
    const read = folder => Uint8Array.from(readFileSync('public/data/' + folder + '/t_' + tx + '_-1.bin')).buffer;
    const rec = decodeTile(read('world')).buildings.find(b => b.id === id);
    const faces = decodeIprTile(read('ipr-3d'), tx, -1).get(slot);
    const roof = fitIprRoof(rec, faces, 0);
    for (const joins of [roof.joins, roof.farJoins]) {
      const distance = (p, q) => Math.hypot(p[0] - q[0], p[2] - q[2]);
      expect(joins.some(j => distance(j.a, j.b) < .001)).toBe(true);
      for (const { a, b } of joins) {
        expect(joins.some(j => distance(b, j.a) < 1e-8)).toBe(true);
        const p = a.map(Math.fround), q = b.map(Math.fround);
        expect((q[0] - p[0]) * (b[0] - a[0]) + (q[2] - p[2]) * (b[2] - a[2])).toBeGreaterThan(0);
      }
    }
    for (const mesh of [roof.near, roof.far]) {
      for (const t of mesh) expect(cross(t.map(p => p.map(Math.fround)))[1]).toBeGreaterThan(0);
    }
  });
