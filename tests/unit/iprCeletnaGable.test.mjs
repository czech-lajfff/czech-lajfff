import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { fitIprRoof } from '../../src/world/iprRoof';
import { roofFile } from '../lib/ipr-catalog.mjs';

it('uzavře svislý klín krytiny ve dvoře za domem V Templu v obou LOD', () => {
  const file = 't_0_-1.bin';
  const { buildings } = decodeTile(readFileSync('public/data/world/' + file));
  const rec = buildings.find(b => b.id === 173673060);
  const bytes = Uint8Array.from(readFileSync('public/data/ipr-3d/' + roofFile(file))).buffer;
  const roof = fitIprRoof(rec, decodeIprTile(bytes, 0, -1).get(572), 8);
  expect(roof).not.toBeNull();
  for (const risers of [roof.risers, roof.farRisers]) {
    const side = risers.find(({ a, b }) => [a, b].some(p => Math.abs(p[0] - 304.5) < 0.01 && Math.abs(p[2] + 13.2) < 0.01) &&
      [a, b].some(p => Math.abs(p[0] - 311.2) < 0.01 && Math.abs(p[2] + 14.7) < 0.01));
    expect(side).toBeDefined();
    expect(Math.max(side.a[1], side.b[1])).toBeCloseTo(34.3, 5);
    expect(side.lowA).toBeCloseTo(30, 5);
    expect(side.lowB).toBeCloseTo(30, 5);
    expect(side.nz).toBeGreaterThan(0.9);
  }
});
